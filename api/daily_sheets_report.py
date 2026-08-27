"""Relatório diário → Google Sheets: leads criados + atendidos no dia.

Duas seções:
  1. Leads CRIADOS no dia — novos deals do Zoho
  2. Leads ATENDIDOS no dia — deals (criados nos últimos 7 dias) onde a SDR
     enviou a primeira mensagem no dia alvo

Roda via GET /api/daily-sheets-report (cron diário 9h BRT).
"""

import os
import re
import json
import time
import logging
from datetime import datetime, timezone, timedelta, date
from http.server import BaseHTTPRequestHandler

import requests
from dotenv import load_dotenv

load_dotenv()

import gspread
from oauth2client.service_account import ServiceAccountCredentials

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
PIPELINE = "Pipeline - Comercial"

UMBLER_BASE = "https://app-utalk.umbler.com/api"
ORG_ID = "aTBZKmY9Efgw_lLY"

SDRS_ALVO = {
    "Ana Carolina", "Lívia Souza", "Vitoria de Aguiar Camargo",
    "Julia Rocha", "Vitória Nogueira",
}

SHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
TAB_CRIADOS = "Relatório Diário"
TAB_ATENDIDOS = "Atendidos Diário"

SHEET_URL = "https://docs.google.com/spreadsheets/d/1DemoOrbitaPlanilhaFicticiaExemplo000000000"
# Demo: webhook fictício. O canal real nunca é chamado por este fork.
SLACK_REPORT_WEBHOOK = "https://hooks.slack.com/services/EXEMPLO/WEBHOOK/demo-ficticio"


# -----------------------------------------------------------------
# Google Sheets
# -----------------------------------------------------------------

def _get_gspread():
    creds_json = os.environ.get("GOOGLE_CREDENTIALS", "")
    if not creds_json:
        raise RuntimeError("GOOGLE_CREDENTIALS not set")
    creds_dict = json.loads(creds_json)
    scope = [
        "https://spreadsheets.google.com/feeds",
        "https://www.googleapis.com/auth/drive",
    ]
    creds = ServiceAccountCredentials.from_json_keyfile_dict(creds_dict, scope)
    return gspread.authorize(creds)


# -----------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------

def _umbler_headers():
    token = os.environ.get("UMBLER_API_TOKEN", "")
    return {"Authorization": f"Bearer {token}"}


def _normalizar_telefone(tel: str) -> str | None:
    if not tel:
        return None
    nums = re.sub(r"[^\d]", "", tel)
    if nums.startswith("55") and 12 <= len(nums) <= 13:
        return f"+{nums}"
    if 10 <= len(nums) <= 11:
        return f"+55{nums}"
    if 12 <= len(nums) <= 13:
        return f"+{nums}"
    return None


def _owner_name(d: dict) -> str:
    o = d.get("Owner")
    return o.get("name", "") if isinstance(o, dict) else ""


def _parse_dt_brt(s):
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return dt.astimezone(BRT)
    except (ValueError, TypeError):
        return None


def _calc_minutes(dt_from_str, dt_to_str):
    if not dt_from_str or not dt_to_str:
        return None
    try:
        a = datetime.fromisoformat(str(dt_from_str).replace("Z", "+00:00"))
        b = datetime.fromisoformat(str(dt_to_str).replace("Z", "+00:00"))
        return (b - a).total_seconds() / 60
    except (ValueError, TypeError):
        return None


def _fmt_delta(minutes):
    if minutes is None:
        return ""
    if minutes < 60:
        return f"{minutes:.0f}min"
    h = int(minutes // 60)
    m = int(minutes % 60)
    return f"{h}h{m:02d}min"


def _is_on_date_brt(iso_str, target_date: date) -> bool:
    """Check if an ISO timestamp falls on target_date in BRT."""
    dt = _parse_dt_brt(iso_str)
    return dt is not None and dt.date() == target_date


# -----------------------------------------------------------------
# Zoho
# -----------------------------------------------------------------

def _get_zoho():
    from infrastructure.zoho_client import ZohoClient
    return ZohoClient()


def _fetch_deals_period(zoho, date_from: str, date_to: str) -> list[dict]:
    todos = []
    p = 1
    while True:
        try:
            criteria = (
                f"((Pipeline:equals:{PIPELINE})"
                f" and (Created_Time:greater_equal:{date_from}T00:00:00-03:00)"
                f" and (Created_Time:less_equal:{date_to}T23:59:59-03:00))"
            )
            resp = requests.get(
                f"{zoho._base_url}/Deals/search",
                headers=zoho._headers(),
                params={
                    "criteria": criteria, "page": p, "per_page": 200,
                    "fields": "id,Deal_Name,Stage,Owner,Created_Time,Telefone,Phone,Tag,Funil",
                },
                timeout=30,
            )
            if not resp.text.strip():
                break
            lote = resp.json().get("data", [])
        except Exception as e:
            if "NO_CONTENT" in str(e) or "LIMIT_REACHED" in str(e):
                break
            raise
        if not lote:
            break
        todos.extend(lote)
        if len(lote) < 200:
            break
        p += 1
        time.sleep(0.3)
    return list({d["id"]: d for d in todos}.values())


def _filtrar(deals: list[dict]) -> list[dict]:
    filtrados = []
    for d in deals:
        tags = d.get("Tag", [])
        if isinstance(tags, list):
            tn = [t.get("name", "") if isinstance(t, dict) else str(t) for t in tags]
        else:
            tn = [str(tags)] if tags else []
        if any("social selling" in t.lower() for t in tn):
            continue
        funil = d.get("Funil", "") or ""
        if isinstance(funil, dict):
            funil = funil.get("name", "") or ""
        if "palestrapati" in funil.lower().replace(" ", ""):
            continue
        if any("palestrapati" in t.lower().replace(" ", "") for t in tn):
            continue
        filtrados.append(d)
    return filtrados


# -----------------------------------------------------------------
# Umbler enrichment (source-based classification)
# -----------------------------------------------------------------

def _buscar_contato(phone: str) -> dict | None:
    try:
        r = requests.get(
            f"{UMBLER_BASE}/v1/contacts/phone/",
            params={"organizationId": ORG_ID, "phoneNumber": phone},
            headers=_umbler_headers(), timeout=10,
        )
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


def _buscar_chats(contact_id: str) -> list:
    try:
        r = requests.get(
            f"{UMBLER_BASE}/v1/contacts/{contact_id}/chats/",
            params={"organizationId": ORG_ID},
            headers=_umbler_headers(), timeout=10,
        )
        if r.status_code == 200:
            data = r.json()
            return data if isinstance(data, list) else data.get("items", data.get("data", []))
        return []
    except Exception:
        return []


def _buscar_primeiras_msgs(chat_id, from_utc, take=15):
    try:
        params = {"organizationId": ORG_ID, "take": take, "direction": "1"}
        if from_utc:
            params["fromEventUtc"] = from_utc
        r = requests.get(
            f"{UMBLER_BASE}/v1/chats/{chat_id}/relative-messages",
            params=params, headers=_umbler_headers(), timeout=10,
        )
        if r.status_code == 200:
            data = r.json()
            return data.get("messages", []) if isinstance(data, dict) else []
        return []
    except Exception:
        return []


def _classificar_primeira_msg(msgs):
    """Returns (origem, first_outbound_at, first_sdr_at, first_contact_at)."""
    origem = None
    first_outbound_at = None
    first_sdr_at = None
    first_contact_at = None

    for m in msgs:
        if not isinstance(m, dict):
            continue
        source = m.get("source", "")
        evt = m.get("eventAtUTC")
        if not evt:
            continue

        # External = SDR via ferramenta externa; Member = SDR via Umbler
        if source in ("External", "Member") and first_outbound_at is None:
            first_outbound_at = evt
            origem = "SDR"

        if source in ("External", "Member") and first_sdr_at is None:
            first_sdr_at = evt

        if source == "Contact" and first_contact_at is None:
            first_contact_at = evt

    return origem, first_outbound_at, first_sdr_at, first_contact_at


def _enrich_single_deal(d: dict):
    """Enrich a single deal with Umbler data (thread-safe)."""
    d["_chat_exists"] = False
    d["_origem"] = None
    d["_first_outbound_at"] = None
    d["_first_sdr_at"] = None
    d["_first_contact_msg_at"] = None

    tel_raw = d.get("Telefone", "") or d.get("Phone", "") or ""
    if "wa.me" in tel_raw:
        m = re.search(r"wa\.me/(\d+)", tel_raw)
        if m:
            tel_raw = m.group(1)

    phone = _normalizar_telefone(tel_raw)
    if not phone:
        return

    contato = _buscar_contato(phone)
    if not contato:
        return

    cid = contato.get("id")
    chats = _buscar_chats(cid)
    if not chats:
        return

    d["_chat_exists"] = True

    for ch in (chats if isinstance(chats, list) else []):
        if not isinstance(ch, dict):
            continue

        chat_id = ch.get("id")
        chat_created = ch.get("createdAtUTC")

        if chat_id and chat_created:
            msgs = _buscar_primeiras_msgs(chat_id, chat_created, take=15)
            origem, first_out, first_sdr, first_contact = _classificar_primeira_msg(msgs)
            if origem:
                d["_origem"] = origem
            if first_out:
                d["_first_outbound_at"] = first_out
            if first_sdr:
                d["_first_sdr_at"] = first_sdr
            if first_contact:
                d["_first_contact_msg_at"] = first_contact

        # Fallback: sectorHistory / orgMemberHistory
        if not d["_first_sdr_at"]:
            for hist in ch.get("sectorHistory", []):
                if not isinstance(hist, dict):
                    continue
                fmr = hist.get("firstMemberReplyMessage")
                if isinstance(fmr, dict) and fmr.get("eventAtUTC"):
                    if not d["_first_sdr_at"] or fmr["eventAtUTC"] < d["_first_sdr_at"]:
                        d["_first_sdr_at"] = fmr["eventAtUTC"]
            for hist in ch.get("organizationMemberHistory", []):
                if not isinstance(hist, dict):
                    continue
                fmr = hist.get("firstMemberReplyMessage")
                if isinstance(fmr, dict) and fmr.get("eventAtUTC"):
                    if not d["_first_sdr_at"] or fmr["eventAtUTC"] < d["_first_sdr_at"]:
                        d["_first_sdr_at"] = fmr["eventAtUTC"]

        if not d["_first_contact_msg_at"]:
            for hist in ch.get("sectorHistory", []):
                if not isinstance(hist, dict):
                    continue
                fcm = hist.get("firstContactMessage")
                if isinstance(fcm, dict) and fcm.get("eventAtUTC"):
                    if not d["_first_contact_msg_at"] or fcm["eventAtUTC"] < d["_first_contact_msg_at"]:
                        d["_first_contact_msg_at"] = fcm["eventAtUTC"]
            for hist in ch.get("organizationMemberHistory", []):
                if not isinstance(hist, dict):
                    continue
                fcm = hist.get("firstContactMessage")
                if isinstance(fcm, dict) and fcm.get("eventAtUTC"):
                    if not d["_first_contact_msg_at"] or fcm["eventAtUTC"] < d["_first_contact_msg_at"]:
                        d["_first_contact_msg_at"] = fcm["eventAtUTC"]


def _enrich_with_umbler(deals: list[dict]) -> list[dict]:
    from concurrent.futures import ThreadPoolExecutor, as_completed
    import threading

    total = len(deals)
    counter = [0]
    lock = threading.Lock()

    def _worker(d):
        _enrich_single_deal(d)
        with lock:
            counter[0] += 1
            if counter[0] % 50 == 0:
                logger.info("  Umbler: %d/%d", counter[0], total)

    with ThreadPoolExecutor(max_workers=10) as pool:
        futures = [pool.submit(_worker, d) for d in deals]
        for f in as_completed(futures):
            f.result()

    logger.info("  Umbler: %d/%d (completo)", total, total)

    return deals


# -----------------------------------------------------------------
# Build rows for Sheets
# -----------------------------------------------------------------

HEADER = [
    "Lead", "SDR", "Estágio", "Criado Zoho (BRT)",
    "Chat Umbler", "Origem 1ª Msg", "1ª Msg Enviada (BRT)",
    "1ª Msg SDR Manual (BRT)", "1ª Resposta Lead (BRT)",
    "Sem Retorno SDR",
    "Tempo Criação→1ªMsg", "Tempo 1ªMsg SDR→Resposta", "Tempo Criação→Resposta",
]


def _deal_to_row(d: dict) -> list[str]:
    created = _parse_dt_brt(d.get("Created_Time"))
    first_outbound = _parse_dt_brt(d.get("_first_outbound_at"))
    first_sdr = _parse_dt_brt(d.get("_first_sdr_at"))
    first_resp = _parse_dt_brt(d.get("_first_contact_msg_at"))

    origem = d.get("_origem", "") or ""
    is_bot = origem == "Bot"

    t_create_to_msg = _calc_minutes(d.get("Created_Time"), d.get("_first_outbound_at"))
    effective_sdr = d.get("_first_sdr_at") or (d.get("_first_outbound_at") if not is_bot else None)
    t_sdr_to_resp = _calc_minutes(effective_sdr, d.get("_first_contact_msg_at"))
    t_create_to_resp = _calc_minutes(d.get("Created_Time"), d.get("_first_contact_msg_at"))

    sem_retorno = "Sim" if first_resp and not first_sdr else ""

    return [
        d.get("Deal_Name", ""),
        _owner_name(d),
        d.get("Stage", ""),
        created.strftime("%d/%m/%Y %H:%M") if created else "",
        "Sim" if d.get("_chat_exists") else "Não",
        origem,
        first_outbound.strftime("%d/%m/%Y %H:%M") if first_outbound else "",
        first_sdr.strftime("%d/%m/%Y %H:%M") if first_sdr else "",
        first_resp.strftime("%d/%m/%Y %H:%M") if first_resp else "",
        sem_retorno,
        _fmt_delta(t_create_to_msg),
        _fmt_delta(t_sdr_to_resp) if t_sdr_to_resp is not None else "",
        _fmt_delta(t_create_to_resp),
    ]


def _build_section(title: str, deals: list[dict]) -> list[list[str]]:
    """Build a section with header + data rows + summary."""
    rows = [HEADER]
    for d in sorted(deals, key=lambda x: x.get("Created_Time", "")):
        rows.append(_deal_to_row(d))

    # Summary: one line per date
    pct = lambda n, t: f"{n/t*100:.0f}%" if t else "-"

    # Group deals by date (Created_Time for criados, _first_outbound_at/_first_sdr_at for atendidos)
    by_date = {}
    for d in deals:
        ct = _parse_dt_brt(d.get("Created_Time"))
        dt_key = ct.strftime("%d/%m/%Y") if ct else "Sem data"
        by_date.setdefault(dt_key, []).append(d)

    rows.append([])
    rows.append(["Data", "Total", "Chat", "Bot", "SDR Msg", "Resp Lead", "% Chat", "% Resp"])
    for dt_key in sorted(by_date.keys(), key=lambda x: x if x == "Sem data" else x[6:]+x[3:5]+x[:2]):
        dd = by_date[dt_key]
        t = len(dd)
        c = sum(1 for d in dd if d.get("_chat_exists"))
        b = sum(1 for d in dd if d.get("_origem") == "Bot")
        s = sum(1 for d in dd if d.get("_origem") == "SDR")
        r = sum(1 for d in dd if d.get("_first_contact_msg_at"))
        rows.append([dt_key, str(t), str(c), str(b), str(s), str(r), pct(c, t), pct(r, t)])

    # Total row
    total = len(deals)
    chat = sum(1 for d in deals if d.get("_chat_exists"))
    bot = sum(1 for d in deals if d.get("_origem") == "Bot")
    sdr_msg = sum(1 for d in deals if d.get("_origem") == "SDR")
    resp = sum(1 for d in deals if d.get("_first_contact_msg_at"))
    rows.append(["TOTAL", str(total), str(chat), str(bot), str(sdr_msg), str(resp), pct(chat, total), pct(resp, total)])

    # Per-SDR breakdown
    rows.append([])
    rows.append(["SDR", "Leads", "Chat", "Bot", "SDR Msg", "Resp Lead"])
    by_sdr = {}
    for d in deals:
        sdr = _owner_name(d)
        if sdr not in SDRS_ALVO:
            continue
        if sdr not in by_sdr:
            by_sdr[sdr] = {"leads": 0, "chat": 0, "bot": 0, "sdr": 0, "resp": 0}
        by_sdr[sdr]["leads"] += 1
        if d.get("_chat_exists"):
            by_sdr[sdr]["chat"] += 1
        if d.get("_origem") == "Bot":
            by_sdr[sdr]["bot"] += 1
        elif d.get("_origem") == "SDR":
            by_sdr[sdr]["sdr"] += 1
        if d.get("_first_contact_msg_at"):
            by_sdr[sdr]["resp"] += 1
    for sdr in sorted(by_sdr.keys()):
        s = by_sdr[sdr]
        rows.append([sdr, str(s["leads"]), str(s["chat"]), str(s["bot"]), str(s["sdr"]), str(s["resp"])])

    return rows


# -----------------------------------------------------------------
# Upload to Sheets
# -----------------------------------------------------------------

def _upload_tab(sh, tab_name: str, rows: list[list[str]]):
    """Upload rows to a specific tab, creating it if needed."""
    try:
        ws = sh.worksheet(tab_name)
        logger.info("Aba '%s' encontrada, atualizando...", tab_name)
    except gspread.WorksheetNotFound:
        ws = sh.add_worksheet(title=tab_name, rows=max(len(rows) + 10, 200), cols=15)
        logger.info("Aba '%s' criada.", tab_name)

    ws.clear()
    ws.update(rows, value_input_option="USER_ENTERED")

    header_fmt = {
        "textFormat": {"bold": True, "foregroundColor": {"red": 1, "green": 1, "blue": 1}},
        "backgroundColor": {"red": 0.2, "green": 0.4, "blue": 0.7},
    }

    # Format header row (row 1)
    if rows:
        ws.format("A1:M1", header_fmt)

    ws.freeze(rows=1)
    ws.columns_auto_resize(0, 13)

    logger.info("Aba '%s': %d linhas", tab_name, len(rows) - 1)


# -----------------------------------------------------------------
# Slack
# -----------------------------------------------------------------

def _build_slack_message(
    label_date: str,
    criados: list[dict],
    atendidos: list[dict],
    all_sdr: list[dict],
    target: date,
) -> str:
    """Build Slack summary with Bot/SDR split + aging report."""
    pct = lambda n, t: f"{n/t*100:.0f}%" if t else "-"

    def _sdr_table(deals, label):
        """Per-SDR table: Contato (External+Member) unified as SDR action."""
        by_sdr = {}
        for d in deals:
            sdr = _owner_name(d)
            if sdr not in SDRS_ALVO:
                continue
            if sdr not in by_sdr:
                by_sdr[sdr] = {"leads": 0, "contato": 0, "resp": 0}
            by_sdr[sdr]["leads"] += 1
            # External + Member = contato da SDR
            if d.get("_first_sdr_at") or d.get("_first_outbound_at"):
                by_sdr[sdr]["contato"] += 1
            if d.get("_first_contact_msg_at"):
                by_sdr[sdr]["resp"] += 1

        tot = sum(s["leads"] for s in by_sdr.values())
        tot_ctt = sum(s["contato"] for s in by_sdr.values())
        tot_resp = sum(s["resp"] for s in by_sdr.values())
        tot_sem = tot - tot_ctt

        rows = [
            f"*{label}:* {tot} leads",
            f"  Contato SDR: {tot_ctt} ({pct(tot_ctt, tot)})  |  Responderam: {tot_resp} ({pct(tot_resp, tot_ctt)})  |  s/Contato: {tot_sem}",
            "```",
            f"{'SDR':<22} {'Leads':>5} {'Contato':>8} {'Resp':>6} {'s/Ctt':>6}",
            "-" * 50,
        ]
        for sdr in sorted(by_sdr.keys()):
            s = by_sdr[sdr]
            p = pct(s["contato"], s["leads"])
            rows.append(f"{sdr:<22} {s['leads']:>5} {s['contato']:>5} ({p:>3}) {s['resp']:>6} {s['leads']-s['contato']:>6}")
        rows.append("-" * 50)
        rows.append(f"{'Total':<22} {tot:>5} {tot_ctt:>5} ({pct(tot_ctt, tot):>3}) {tot_resp:>6} {tot_sem:>6}")
        rows.append("```")
        return rows

    # Entry date breakdown for atendidos
    by_date = {}
    for d in atendidos:
        ct = _parse_dt_brt(d.get("Created_Time"))
        dt_key = ct.strftime("%d/%m") if ct else "?"
        by_date.setdefault(dt_key, 0)
        by_date[dt_key] += 1
    date_info = ", ".join(f"{dt}: {n}" for dt, n in sorted(by_date.items(),
        key=lambda x: x[0] if x[0] == "?" else x[0][3:] + x[0][:2]))

    lines = [
        f":bar_chart: *Relatório Diário — {label_date}*",
        "",
    ]

    # Section 1: Criados hoje
    lines.extend(_sdr_table(criados, f"Leads criados em {label_date}"))

    # Section 2: Atendidos (criados antes)
    if atendidos:
        lines.append("")
        lines.extend(_sdr_table(atendidos, "Atendidos hoje (entrada anterior)"))
        lines.append(f"_Datas de entrada:_ {date_info}")

    # Section 3: Aging Report (backlog 7 dias)
    lines.append("")
    lines.append("*:hourglass_flowing_sand: Aging Report (7 dias)*")
    aging = {}
    for d in all_sdr:
        ct = _parse_dt_brt(d.get("Created_Time"))
        if not ct:
            continue
        dk = ct.strftime("%d/%m")
        aging.setdefault(dk, {"tot": 0, "abord": 0, "resp": 0})
        aging[dk]["tot"] += 1
        if d.get("_first_sdr_at") or d.get("_first_outbound_at"):
            aging[dk]["abord"] += 1
        if d.get("_first_contact_msg_at"):
            aging[dk]["resp"] += 1

    lines.append("```")
    lines.append(f"{'Entrada':<10} {'Leads':>5} {'Abord':>6} {'%Abd':>6} {'Resp':>5} {'%Rsp':>6}")
    lines.append("-" * 40)
    t_tot = t_abd = t_rsp = 0
    for dk in sorted(aging.keys(), key=lambda x: x[3:] + x[:2]):
        a = aging[dk]
        t_tot += a["tot"]; t_abd += a["abord"]; t_rsp += a["resp"]
        lines.append(f"{dk:<10} {a['tot']:>5} {a['abord']:>6} {pct(a['abord'], a['tot']):>6} {a['resp']:>5} {pct(a['resp'], a['abord']):>6}")
    lines.append("-" * 40)
    lines.append(f"{'Total':<10} {t_tot:>5} {t_abd:>6} {pct(t_abd, t_tot):>6} {t_rsp:>5} {pct(t_rsp, t_abd):>6}")
    lines.append("```")

    # Cobertura Umbler
    tot_leads = len([d for d in criados + atendidos if _owner_name(d) in SDRS_ALVO])
    com_chat = sum(1 for d in criados + atendidos if _owner_name(d) in SDRS_ALVO and d.get("_chat_exists"))
    cobertura = pct(com_chat, tot_leads)
    lines.append("")
    lines.append(f":satellite: _Cobertura Umbler: {com_chat}/{tot_leads} leads rastreados ({cobertura}). Contatos feitos por fora do Umbler não aparecem neste relatório._")

    lines.append("")
    lines.append(f":link: <{SHEET_URL}|Abrir planilha>")

    return "\n".join(lines)


def _send_slack(message: str):
    """Send message to dedicated Slack report webhook."""
    webhook_url = SLACK_REPORT_WEBHOOK
    try:
        resp = requests.post(webhook_url, json={"text": message}, timeout=10)
        logger.info("Slack report: %s", resp.status_code)
    except Exception as e:
        logger.error("Erro ao enviar Slack: %s", e)


# -----------------------------------------------------------------
# Main logic
# -----------------------------------------------------------------

def generate_and_upload(target: date | None = None) -> str:
    zoho = _get_zoho()
    agora = datetime.now(BRT)

    if target is None:
        target = agora.date()

    # Fetch deals from last 7 days (to find "atendidos hoje" that were created earlier)
    lookback_start = target - timedelta(days=7)
    logger.info("Buscando deals de %s a %s...", lookback_start, target)

    all_deals = _filtrar(_fetch_deals_period(zoho, lookback_start.isoformat(), target.isoformat()))
    all_sdr = [d for d in all_deals if _owner_name(d) in SDRS_ALVO]
    logger.info("  %d deals (SDRs alvo: %d)", len(all_deals), len(all_sdr))

    logger.info("Cruzando %d deals com Umbler...", len(all_sdr))
    _enrich_with_umbler(all_sdr)

    # Split into two groups
    criados_hoje = [d for d in all_sdr if _is_on_date_brt(d.get("Created_Time"), target)]

    # "Atendidos hoje": first SDR msg (Member) or first outbound on target date,
    # but NOT created today (those are already in criados_hoje)
    criados_ids = {d["id"] for d in criados_hoje}
    atendidos_hoje = [
        d for d in all_sdr
        if d["id"] not in criados_ids
        and (
            _is_on_date_brt(d.get("_first_sdr_at"), target)
            or _is_on_date_brt(d.get("_first_outbound_at"), target)
        )
    ]

    logger.info("  Criados hoje: %d | Atendidos hoje: %d", len(criados_hoje), len(atendidos_hoje))

    # Build rows for each tab
    label_date = target.strftime("%d/%m/%Y")
    criados_rows = _build_section(f"LEADS CRIADOS — {label_date}", criados_hoje)
    atendidos_rows = _build_section(f"LEADS ATENDIDOS — {label_date} (criados antes)", atendidos_hoje)

    # Upload to separate tabs
    gc = _get_gspread()
    sh = gc.open(SHEET_NAME)
    _upload_tab(sh, TAB_CRIADOS, criados_rows)
    _upload_tab(sh, TAB_ATENDIDOS, atendidos_rows)

    summary = (
        f"Relatório {label_date}: "
        f"{len(criados_hoje)} criados, {len(atendidos_hoje)} atendidos"
    )
    logger.info(summary)

    # Send Slack notification
    slack_msg = _build_slack_message(label_date, criados_hoje, atendidos_hoje, all_sdr, target)
    _send_slack(slack_msg)

    return f"{summary}\n{sh.url}"


# -----------------------------------------------------------------
# Vercel handler
# -----------------------------------------------------------------

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            # Allow ?date=2026-03-25 override
            from urllib.parse import urlparse, parse_qs
            qs = parse_qs(urlparse(self.path).query)
            target = None
            if "date" in qs:
                target = date.fromisoformat(qs["date"][0])

            result = generate_and_upload(target)
            self._respond(200, f"OK\n\n{result}")
        except Exception as exc:
            logger.exception("Erro no daily sheets report")
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))


if __name__ == "__main__":
    import sys
    target = None
    if len(sys.argv) > 1:
        target = date.fromisoformat(sys.argv[1])
    print(generate_and_upload(target))
