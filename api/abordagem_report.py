"""Relatório diário de abordagens SDR — Zoho × Umbler Talk.

Três seções:
  1. Leads CRIADOS no dia alvo — quantos foram abordados (script enviado)
  2. Leads ATENDIDOS no dia alvo (entrada anterior) — leads de dias anteriores
     cuja abordagem (script) foi enviada no dia alvo
  3. Aging Report (7 dias) — panorama dos últimos 7 dias úteis

Critério de abordagem: mensagem contendo "equipe da Renata Villas".

Roda via GET /api/abordagem-report (cron diário 09h BRT).
"""

import os
import re
import time
import logging
from datetime import datetime, timezone, timedelta, date
from http.server import BaseHTTPRequestHandler
from collections import defaultdict, Counter

import requests
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
PIPELINE = "Pipeline - Comercial"

UMBLER_BASE = "https://app-utalk.umbler.com/api"
ORG_ID = "aTBZKmY9Efgw_lLY"

SCRIPT_ABORDAGEM = "equipe da renata andrade"

SHEET_URL = "https://docs.google.com/spreadsheets/d/1DemoOrbitaPlanilhaFicticiaExemplo000000000"

# SDRs pré-vendas (nome → Slack user ID)
SDRS = {
    "Julia Rocha":           "U04579D818F",
    "Ana Carolina":            "U0A48163C97",
    "Lívia Souza":             "U037A3FC522",
    "Vitoria de Aguiar Camargo": "U0804D3C0E3",
    "Vitória Camargo":          "U0804D3C0E3",
}

DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


# -----------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------

def _umbler_headers():
    token = os.environ.get("UMBLER_API_TOKEN", "")
    return {"Authorization": f"Bearer {token}"}


def _normalizar_telefone(tel: str) -> str | None:
    if not tel:
        return None
    if "wa.me" in tel:
        m = re.search(r"wa\.me/(\d+)", tel)
        if m:
            tel = m.group(1)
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


def _parse_date_brt(s) -> date | None:
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return dt.astimezone(BRT).date()
    except (ValueError, TypeError):
        return None


def _is_sdr(name: str) -> bool:
    return name in SDRS


# -----------------------------------------------------------------
# Zoho
# -----------------------------------------------------------------

def _get_zoho():
    from infrastructure.zoho_client import ZohoClient
    return ZohoClient()


def _fetch_deals_range(zoho, dt_from: str, dt_to: str) -> list[dict]:
    """Busca deals do Pipeline Comercial entre dt_from e dt_to."""
    todos = []
    p = 1
    while True:
        criteria = (
            f"((Pipeline:equals:{PIPELINE})"
            f" and (Created_Time:greater_equal:{dt_from}T00:00:00-03:00)"
            f" and (Created_Time:less_equal:{dt_to}T23:59:59-03:00))"
        )
        try:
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
    result = []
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
        result.append(d)
    return result


# -----------------------------------------------------------------
# Umbler — verificação de abordagem com timestamp
# -----------------------------------------------------------------

def _verificar_abordagem(phone: str) -> dict:
    """Retorna {abordado, respondeu, abordagem_date (date BRT), respondeu_date}."""
    result = {
        "abordado": False,
        "respondeu": False,
        "abordagem_date": None,
        "respondeu_date": None,
    }
    try:
        r = requests.get(
            f"{UMBLER_BASE}/v1/contacts/phone/",
            params={"organizationId": ORG_ID, "phoneNumber": phone},
            headers=_umbler_headers(), timeout=10,
        )
        if r.status_code != 200:
            return result
        contato = r.json()
        if not contato or not contato.get("id"):
            return result

        r2 = requests.get(
            f"{UMBLER_BASE}/v1/contacts/{contato['id']}/chats/",
            params={"organizationId": ORG_ID},
            headers=_umbler_headers(), timeout=10,
        )
        if r2.status_code != 200:
            return result
        data = r2.json()
        chats = data if isinstance(data, list) else data.get("items", data.get("data", []))
        if not chats:
            return result

        for ch in chats:
            if not isinstance(ch, dict):
                continue
            chat_id = ch.get("id")
            chat_created = ch.get("createdAtUTC")
            if not chat_id:
                continue

            params = {"organizationId": ORG_ID, "take": 20, "direction": "1"}
            if chat_created:
                params["fromEventUtc"] = chat_created
            r3 = requests.get(
                f"{UMBLER_BASE}/v1/chats/{chat_id}/relative-messages",
                params=params, headers=_umbler_headers(), timeout=10,
            )
            if r3.status_code != 200:
                continue
            msg_data = r3.json()
            msgs = msg_data.get("messages", []) if isinstance(msg_data, dict) else []

            for m in msgs:
                if not isinstance(m, dict):
                    continue
                source = m.get("source", "")
                content = (m.get("content", "") or m.get("text", "") or "").lower()
                evt = m.get("eventAtUTC") or m.get("createdAtUTC")

                if source in ("External", "Member") and SCRIPT_ABORDAGEM in content:
                    if not result["abordado"]:
                        result["abordado"] = True
                        result["abordagem_date"] = _parse_date_brt(evt)

                if source == "Contact" and not result["respondeu"]:
                    result["respondeu"] = True
                    result["respondeu_date"] = _parse_date_brt(evt)

            time.sleep(0.05)
            if result["abordado"]:
                break

    except Exception as e:
        logger.warning("Erro verificando %s: %s", phone, e)

    return result


# -----------------------------------------------------------------
# Enriquecer deals
# -----------------------------------------------------------------

def _enriquecer(deals: list[dict]) -> list[dict]:
    total = len(deals)
    for i, d in enumerate(deals):
        d["_abordado"] = False
        d["_respondeu"] = False
        d["_sem_telefone"] = False
        d["_abordagem_date"] = None

        tel_raw = d.get("Telefone", "") or d.get("Phone", "") or ""
        if "wa.me" in tel_raw:
            m = re.search(r"wa\.me/(\d+)", tel_raw)
            if m:
                tel_raw = m.group(1)

        phone = _normalizar_telefone(tel_raw)
        if not phone:
            d["_sem_telefone"] = True
            continue

        resultado = _verificar_abordagem(phone)
        d["_abordado"] = resultado["abordado"]
        d["_respondeu"] = resultado["respondeu"]
        d["_abordagem_date"] = resultado["abordagem_date"]

        if (i + 1) % 30 == 0:
            logger.info("  Umbler: %d/%d", i + 1, total)
        time.sleep(0.08)

    return deals


# -----------------------------------------------------------------
# Build Slack message
# -----------------------------------------------------------------

def _sdr_table(deals: list[dict]) -> str:
    """Monta tabela por SDR no formato fixo."""
    by_sdr = defaultdict(lambda: {"leads": 0, "abord": 0, "resp": 0, "sem": 0})
    for d in deals:
        sdr = _owner_name(d)
        if not _is_sdr(sdr):
            continue
        by_sdr[sdr]["leads"] += 1
        if d["_abordado"]:
            by_sdr[sdr]["abord"] += 1
        if d["_respondeu"]:
            by_sdr[sdr]["resp"] += 1
        if not d["_abordado"] and not d.get("_sem_telefone"):
            by_sdr[sdr]["sem"] += 1

    lines = []
    lines.append(f"{'SDR':<24} {'Leads':>5}  {'Contato':>11}  {'Resp':>5}  {'s/Ctt':>5}")
    lines.append("-" * 58)

    t_leads = t_abord = t_resp = t_sem = 0
    for sdr in sorted(by_sdr.keys()):
        s = by_sdr[sdr]
        pct = f"({s['abord']/s['leads']*100:.0f}%)" if s["leads"] else ""
        contato_str = f"{s['abord']} {pct}"
        lines.append(
            f"{sdr:<24} {s['leads']:>5}  {contato_str:>11}  {s['resp']:>5}  {s['sem']:>5}"
        )
        t_leads += s["leads"]
        t_abord += s["abord"]
        t_resp += s["resp"]
        t_sem += s["sem"]

    lines.append("-" * 58)
    pct_t = f"({t_abord/t_leads*100:.0f}%)" if t_leads else ""
    lines.append(
        f"{'Total':<24} {t_leads:>5}  {f'{t_abord} {pct_t}':>11}  {t_resp:>5}  {t_sem:>5}"
    )
    return "\n".join(lines)


def _build_message(
    criados: list[dict],
    atendidos: list[dict],
    aging_deals: list[dict],
    dt_alvo: date,
    aging_start: date,
) -> str:
    """Monta mensagem Slack com 3 seções."""

    # ── Seção 1: Leads criados no dia ────────────────────────
    total_c = len(criados)
    abord_c = sum(1 for d in criados if d["_abordado"])
    resp_c = sum(1 for d in criados if d["_respondeu"])
    sem_c = total_c - abord_c
    pct_abord_c = f"{abord_c/total_c*100:.0f}%" if total_c else "0%"
    pct_resp_c = f"{resp_c/abord_c*100:.0f}%" if abord_c else "0%"

    lines = [
        f"*Relatório Diário — {dt_alvo.strftime('%d/%m/%Y')}*",
        "",
        f"*Leads criados em {dt_alvo.strftime('%d/%m/%Y')}: {total_c} leads*",
        f"  Contato SDR: {abord_c} ({pct_abord_c})  |  Responderam: {resp_c} ({pct_resp_c})  |  s/Contato: {sem_c}",
        "",
        "```",
        _sdr_table(criados),
        "```",
    ]

    # ── Seção 2: Atendidos hoje (entrada anterior) ───────────
    total_a = len(atendidos)
    if total_a > 0:
        abord_a = sum(1 for d in atendidos if d["_abordado"])
        resp_a = sum(1 for d in atendidos if d["_respondeu"])
        sem_a = total_a - abord_a
        pct_abord_a = f"{abord_a/total_a*100:.0f}%" if total_a else "0%"
        pct_resp_a = f"{resp_a/abord_a*100:.0f}%" if abord_a else "0%"

        # Distribuição por data de entrada
        datas_entrada = Counter()
        for d in atendidos:
            dt_criado = _parse_date_brt(d.get("Created_Time"))
            if dt_criado:
                datas_entrada[dt_criado] += 1

        datas_str = ", ".join(
            f"{dt.strftime('%d/%m')}: {n}"
            for dt, n in sorted(datas_entrada.items())
        )

        lines += [
            "",
            f"*Atendidos hoje (entrada anterior): {total_a} leads*",
            f"  Contato SDR: {abord_a} ({pct_abord_a})  |  Responderam: {resp_a} ({pct_resp_a})  |  s/Contato: {sem_a}",
            "",
            "```",
            _sdr_table(atendidos),
            "```",
            f"Datas de entrada: {datas_str}",
        ]

    # ── Seção 3: Aging Report (7 dias) ──────────────────────
    by_date = defaultdict(lambda: {"leads": 0, "abord": 0, "resp": 0})
    for d in aging_deals:
        dt_criado = _parse_date_brt(d.get("Created_Time"))
        if not dt_criado:
            continue
        by_date[dt_criado]["leads"] += 1
        if d["_abordado"]:
            by_date[dt_criado]["abord"] += 1
        if d["_respondeu"]:
            by_date[dt_criado]["resp"] += 1

    if by_date:
        aging_lines = []
        aging_lines.append(f"{'Entrada':>10}  {'Leads':>5}  {'Abord':>5}  {'%Abd':>5}  {'Resp':>5}  {'%Rsp':>5}")
        aging_lines.append("-" * 45)

        t_leads = t_abord = t_resp = 0
        for dt_dia in sorted(by_date.keys()):
            s = by_date[dt_dia]
            pct_a = f"{s['abord']/s['leads']*100:.0f}%" if s["leads"] else "-"
            pct_r = f"{s['resp']/s['abord']*100:.0f}%" if s["abord"] else "-"
            aging_lines.append(
                f"{dt_dia.strftime('%d/%m'):>10}  {s['leads']:>5}  {s['abord']:>5}  {pct_a:>5}  {s['resp']:>5}  {pct_r:>5}"
            )
            t_leads += s["leads"]
            t_abord += s["abord"]
            t_resp += s["resp"]

        aging_lines.append("-" * 45)
        pct_at = f"{t_abord/t_leads*100:.0f}%" if t_leads else "-"
        pct_rt = f"{t_resp/t_abord*100:.0f}%" if t_abord else "-"
        aging_lines.append(
            f"{'Total':>10}  {t_leads:>5}  {t_abord:>5}  {pct_at:>5}  {t_resp:>5}  {pct_rt:>5}"
        )

        lines += [
            "",
            ":hourglass_flowing_sand: *Aging Report (7 dias)*",
            "```",
            "\n".join(aging_lines),
            "```",
        ]

    # ── Link planilha ────────────────────────────────────────
    lines += [
        "",
        f":link: <{SHEET_URL}|Abrir planilha>",
    ]

    return "\n".join(lines)


# -----------------------------------------------------------------
# Main logic
# -----------------------------------------------------------------

def generate_and_send() -> str:
    zoho = _get_zoho()
    agora = datetime.now(BRT)
    ontem = (agora - timedelta(days=1)).date()

    # Pular fim de semana
    if ontem.weekday() == 6:  # domingo
        ontem = ontem - timedelta(days=2)
    elif ontem.weekday() == 5:  # sábado
        ontem = ontem - timedelta(days=1)

    # Aging: últimos 7 dias úteis (recuando ~10 dias para cobrir fins de semana)
    aging_start = ontem - timedelta(days=9)

    logger.info("Período: %s (aging desde %s)", ontem, aging_start)

    # 1. Buscar TODOS os deals do período aging
    logger.info("Buscando deals de %s a %s...", aging_start, ontem)
    all_deals = _filtrar(_fetch_deals_range(zoho, aging_start.isoformat(), ontem.isoformat()))
    logger.info("  %d deals encontrados", len(all_deals))

    if not all_deals:
        return f"Nenhum deal encontrado no período."

    # 2. Enriquecer com Umbler (todos de uma vez)
    logger.info("Verificando abordagem no Umbler (%d deals)...", len(all_deals))
    _enriquecer(all_deals)

    # 3. Separar: criados no dia vs atendidos hoje (entrada anterior)
    criados = []
    atendidos = []
    aging_deals = []

    for d in all_deals:
        dt_criado = _parse_date_brt(d.get("Created_Time"))
        if not dt_criado:
            continue

        # Só dias úteis no aging
        if dt_criado.weekday() < 5:
            aging_deals.append(d)

        if dt_criado == ontem:
            criados.append(d)
        elif d["_abordagem_date"] == ontem:
            # Lead de dia anterior, abordado no dia alvo
            atendidos.append(d)

    logger.info("  Criados: %d | Atendidos hoje: %d | Aging: %d",
                len(criados), len(atendidos), len(aging_deals))

    # 4. Montar e enviar mensagem
    message = _build_message(criados, atendidos, aging_deals, ontem, aging_start)

    webhook_url = (
        os.environ.get("PIPELINE_REPORT_WEBHOOK_URL")
        or os.environ.get("SLACK_WEBHOOK_URL")
    )
    if not webhook_url:
        raise RuntimeError("SLACK_WEBHOOK_URL não configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Relatório de abordagens enviado.")
    return message


# -----------------------------------------------------------------
# Vercel handler
# -----------------------------------------------------------------

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            msg = generate_and_send()
            self._respond(200, f"Enviado.\n\n{msg}")
        except Exception as exc:
            logger.exception("Erro no relatório de abordagens")
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
