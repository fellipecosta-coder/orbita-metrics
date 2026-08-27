"""Relatório diário Slack: funil Umbler Talk do dia anterior.

Cruza leads criados ontem no Zoho com dados do Umbler Talk e envia
um resumo para o Slack com: Criados | Bot contactou | SDR enviou | Lead respondeu.

Roda via GET /api/daily-umbler-report (cron diário).
"""

import os
import re
import time
import logging
from datetime import datetime, timezone, timedelta, date
from http.server import BaseHTTPRequestHandler
from collections import Counter, defaultdict

import requests

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
PIPELINE = "Pipeline - Comercial"

UMBLER_BASE = "https://app-utalk.umbler.com/api"
UMBLER_TOKEN_VAR = "UMBLER_API_TOKEN"
ORG_ID = "aTBZKmY9Efgw_lLY"

PRE_VENDAS = {
    "Lívia Souza", "Ana Carolina", "Vitoria de Aguiar Camargo",
    "Julia Rocha", "Vitória Nogueira",
}

DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


# -----------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------

def _umbler_headers():
    token = os.environ.get(UMBLER_TOKEN_VAR, "")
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


def _buscar_contato(phone: str) -> dict | None:
    try:
        r = requests.get(
            f"{UMBLER_BASE}/v1/contacts/phone/",
            params={"organizationId": ORG_ID, "phoneNumber": phone},
            headers=_umbler_headers(),
            timeout=10,
        )
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


def _buscar_chats(contact_id: str) -> list:
    try:
        r = requests.get(
            f"{UMBLER_BASE}/v1/contacts/{contact_id}/chats/",
            params={"organizationId": ORG_ID},
            headers=_umbler_headers(),
            timeout=10,
        )
        if r.status_code == 200:
            data = r.json()
            return data if isinstance(data, list) else data.get("items", data.get("data", []))
        return []
    except Exception:
        return []


def _parse_date_brt(s) -> str | None:
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return dt.astimezone(BRT).strftime("%Y-%m-%d")
    except (ValueError, TypeError):
        return None


def _owner_name(d: dict) -> str:
    o = d.get("Owner")
    return o.get("name", "") if isinstance(o, dict) else ""


# -----------------------------------------------------------------
# Zoho fetch
# -----------------------------------------------------------------

def _get_zoho():
    from infrastructure.zoho_client import ZohoClient
    return ZohoClient()


def _fetch_deals_period(zoho, date_from: str, date_to: str) -> list[dict]:
    """Busca deals do Pipeline Comercial criados entre date_from e date_to."""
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
                params={"criteria": criteria, "page": p, "per_page": 200,
                        "fields": "id,Deal_Name,Stage,Owner,Created_Time,Telefone,Phone,Tag,Funil"},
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
    """Remove Social Selling e PalestraPaTI."""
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
# Cruzar com Umbler
# -----------------------------------------------------------------

def _cruzar_umbler(deals: list[dict]) -> list[dict]:
    """Enriquece cada deal com flags _has_chat, _sdr_replied, _lead_replied."""
    for i, d in enumerate(deals):
        d["_has_chat"] = False
        d["_sdr_replied"] = False
        d["_lead_replied"] = False

        tel_raw = d.get("Telefone", "") or d.get("Phone", "") or ""
        if "wa.me" in tel_raw:
            m = re.search(r"wa\.me/(\d+)", tel_raw)
            if m:
                tel_raw = m.group(1)

        phone = _normalizar_telefone(tel_raw)
        if not phone:
            continue

        contato = _buscar_contato(phone)
        if not contato:
            continue

        cid = contato.get("id")
        chats = _buscar_chats(cid)
        if not chats:
            continue

        d["_has_chat"] = True

        for ch in (chats if isinstance(chats, list) else []):
            if not isinstance(ch, dict):
                continue

            lm = ch.get("lastMessage", {}) or {}
            if lm.get("source") == "Contact":
                d["_lead_replied"] = True
            if lm.get("source") == "Member":
                d["_sdr_replied"] = True

            for hist in ch.get("organizationMemberHistory", []):
                if isinstance(hist, dict):
                    if hist.get("firstMemberReplyMessage"):
                        d["_sdr_replied"] = True
                    if hist.get("firstContactMessage"):
                        d["_lead_replied"] = True

            for hist in ch.get("sectorHistory", []):
                if isinstance(hist, dict):
                    if hist.get("firstMemberReplyMessage"):
                        d["_sdr_replied"] = True
                    if hist.get("firstContactMessage"):
                        d["_lead_replied"] = True

        if (i + 1) % 30 == 0:
            logger.info("  Umbler: %d/%d", i + 1, len(deals))
        time.sleep(0.08)

    return deals


# -----------------------------------------------------------------
# Build Slack message
# -----------------------------------------------------------------

def _build_day_block(label: str, deals: list[dict]) -> list[str]:
    total = len(deals)
    bot = sum(1 for d in deals if d.get("_has_chat"))
    sdr = sum(1 for d in deals if d.get("_sdr_replied"))
    resp = sum(1 for d in deals if d.get("_lead_replied"))

    pct = lambda p, t: f"{p/t*100:.0f}%" if t else "-"

    lines = [
        f"*{label}*  —  {total} leads criados",
        f"   \U0001f916  Bot contactou:  *{bot}*  ({pct(bot, total)})",
        f"   \U0001f4ac  SDR enviou msg: *{sdr}*  ({pct(sdr, total)})",
        f"   \u2705  Lead respondeu: *{resp}*  ({pct(resp, total)})",
    ]

    # Por owner (só pré-vendas)
    oc = Counter()
    osr = Counter()
    olr = Counter()
    for d in deals:
        owner = _owner_name(d)
        if owner not in PRE_VENDAS:
            continue
        if d.get("_has_chat"):
            oc[owner] += 1
        if d.get("_sdr_replied"):
            osr[owner] += 1
        if d.get("_lead_replied"):
            olr[owner] += 1

    if oc:
        lines.append("")
        lines.append(f"   {'SDR':<22} {'Bot':>5} {'SDR':>5} {'Resp':>5}")
        for owner in sorted(oc.keys()):
            b = oc.get(owner, 0)
            s = osr.get(owner, 0)
            r = olr.get(owner, 0)
            short = owner.split()[0] if owner else "?"
            lines.append(f"   {owner:<22} {b:>5} {s:>5} {r:>5}")

    return lines


def build_message(
    ontem_deals: list[dict],
    semana_deals: list[dict],
    data_ontem: date,
    data_inicio_semana: date,
) -> str:
    dow = DIAS_SEMANA[data_ontem.weekday()]
    label_ontem = f"{data_ontem.strftime('%d/%m')} ({dow})"
    label_semana = f"Semana {data_inicio_semana.strftime('%d/%m')} — {data_ontem.strftime('%d/%m')}"

    agora = datetime.now(BRT).strftime("%d/%m/%Y %H:%M")

    lines = [
        f"\U0001f4ca *Relatório Diário Umbler — {agora}*",
        "",
        "\u2500" * 30,
    ]

    # Ontem
    lines += _build_day_block(f"\U0001f4c5 Ontem — {label_ontem}", ontem_deals)
    lines.append("")
    lines.append("\u2500" * 30)

    # Semana acumulada
    lines += _build_day_block(f"\U0001f4c6 Acumulado — {label_semana}", semana_deals)

    return "\n".join(lines)


# -----------------------------------------------------------------
# Main logic
# -----------------------------------------------------------------

def generate_and_send() -> str:
    zoho = _get_zoho()
    agora = datetime.now(BRT)
    ontem = (agora - timedelta(days=1)).date()

    # Início da semana (segunda)
    dias_desde_seg = ontem.weekday()  # 0=seg
    inicio_semana = ontem - timedelta(days=dias_desde_seg)

    str_ontem = ontem.isoformat()
    str_inicio = inicio_semana.isoformat()

    logger.info("Buscando deals de ontem (%s)...", str_ontem)
    deals_ontem = _filtrar(_fetch_deals_period(zoho, str_ontem, str_ontem))
    logger.info("  %d deals ontem", len(deals_ontem))

    logger.info("Buscando deals da semana (%s a %s)...", str_inicio, str_ontem)
    deals_semana = _filtrar(_fetch_deals_period(zoho, str_inicio, str_ontem))
    logger.info("  %d deals na semana", len(deals_semana))

    # Cruzar com Umbler — semana inclui ontem, então cruzar só semana
    logger.info("Cruzando %d deals com Umbler...", len(deals_semana))
    _cruzar_umbler(deals_semana)

    # Extrair deals de ontem da semana (já cruzados)
    ids_ontem = {d["id"] for d in deals_ontem}
    deals_ontem_cruzados = [d for d in deals_semana if d["id"] in ids_ontem]

    message = build_message(deals_ontem_cruzados, deals_semana, ontem, inicio_semana)

    # Enviar
    webhook_url = (
        os.environ.get("PIPELINE_REPORT_WEBHOOK_URL")
        or os.environ.get("SLACK_WEBHOOK_URL")
    )
    if not webhook_url:
        raise RuntimeError("SLACK_WEBHOOK_URL não configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Daily Umbler report enviado.")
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
            logger.exception("Erro no daily umbler report")
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
