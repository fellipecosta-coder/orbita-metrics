"""Relatório Slack: leads parados em Novo Deal (>1 dia) e Reunião Agendada
com data vencida.

Roda via GET /api/stale-leads-report (cron ou manual).
"""

import os
import time
import logging
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler

import requests

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
PIPELINE = "Pipeline - Comercial"
CREATED_FROM = "2026-03-01T00:00:00-03:00"
FIELDS_NOVO = "id,Deal_Name,Stage,Owner,Created_Time,Hora_Entrada,Telefone,Pipeline"
FIELDS_REUNIAO = "id,Deal_Name,Stage,Owner,Hora_da_Reuni_o,Data_do_Agendamento,Executiva_de_Vendas,Executiva_de_Pre_Vendas,Telefone,Pipeline,Link_da_Reuni_o"


# -----------------------------------------------------------------
# Zoho helpers
# -----------------------------------------------------------------

def _get_zoho():
    from infrastructure.zoho_client import ZohoClient
    return ZohoClient()


def _search(zoho, criteria: str, fields: str) -> list[dict]:
    todos = []
    p = 1
    while True:
        try:
            resp = requests.get(
                f"{zoho._base_url}/Deals/search",
                headers=zoho._headers(),
                params={"criteria": criteria, "page": p, "per_page": 200, "fields": fields},
                timeout=30,
            )
            if not resp.text.strip():
                break
            data = resp.json()
            lote = data.get("data", [])
        except Exception as e:
            if "NO_CONTENT" in str(e):
                break
            raise
        if not lote:
            break
        todos.extend(lote)
        if len(lote) < 200:
            break
        p += 1
        time.sleep(0.2)
    return todos


# -----------------------------------------------------------------
# Novo Deal > 1 dia
# -----------------------------------------------------------------

def _fetch_stale_novo_deal(zoho) -> list[dict]:
    criteria = (
        f"((Stage:equals:Novo Deal)"
        f" and (Pipeline:equals:{PIPELINE})"
        f" and (Created_Time:greater_equal:{CREATED_FROM}))"
    )
    deals = _search(zoho, criteria, FIELDS_NOVO)

    agora = datetime.now(BRT)
    stale = []
    for d in deals:
        created = d.get("Created_Time", "")
        if not created:
            continue
        try:
            dt = datetime.fromisoformat(created)
        except ValueError:
            continue
        delta = agora - dt
        if delta.total_seconds() > 86400:  # > 1 dia
            d["_dias_parado"] = delta.days
            stale.append(d)

    stale.sort(key=lambda x: x.get("_dias_parado", 0), reverse=True)
    return stale


# -----------------------------------------------------------------
# Reunião Agendada vencida
# -----------------------------------------------------------------

def _fetch_reuniao_vencida(zoho) -> list[dict]:
    criteria = (
        f"((Stage:equals:Reunião Agendada)"
        f" and (Pipeline:equals:{PIPELINE})"
        f" and (Created_Time:greater_equal:{CREATED_FROM}))"
    )
    deals = _search(zoho, criteria, FIELDS_REUNIAO)

    agora = datetime.now(BRT)
    vencidas = []
    for d in deals:
        hora_reuniao = d.get("Hora_da_Reuni_o", "")
        if not hora_reuniao:
            # Sem data de reunião marcada — sinalizar também
            d["_status_reuniao"] = "Sem data marcada"
            d["_dias_vencida"] = 0
            vencidas.append(d)
            continue
        try:
            dt = datetime.fromisoformat(hora_reuniao)
        except ValueError:
            continue
        if dt < agora:
            delta = agora - dt
            d["_dias_vencida"] = delta.days
            d["_hora_reuniao_fmt"] = dt.strftime("%d/%m %H:%M")
            d["_status_reuniao"] = f"Vencida há {delta.days}d" if delta.days > 0 else "Vencida hoje"
            vencidas.append(d)

    vencidas.sort(key=lambda x: x.get("_dias_vencida", 0), reverse=True)
    return vencidas


# -----------------------------------------------------------------
# Build Slack message
# -----------------------------------------------------------------

def _owner_name(d: dict) -> str:
    o = d.get("Owner")
    return o.get("name", "") if isinstance(o, dict) else ""


def _sdr_name(d: dict) -> str:
    sdr = d.get("Executiva_de_Pre_Vendas")
    if isinstance(sdr, dict) and sdr.get("name"):
        return sdr["name"]
    return _owner_name(d)


def build_message(stale: list[dict], vencidas: list[dict]) -> str:
    agora = datetime.now(BRT)
    hoje = agora.strftime("%d/%m/%Y %H:%M")

    lines = [
        f"\U0001f6a8 *Alerta de Leads Parados — {hoje}*",
        "",
    ]

    # --- Novo Deal > 1 dia ---
    lines.append("━━━━━━━━━━━━━━━━━━━━━━━━")
    lines.append(f"\U0001f534 *Leads em Novo Deal há mais de 1 dia: {len(stale)}*")

    if stale:
        # Agrupar por owner
        by_owner: dict[str, list] = {}
        for d in stale:
            owner = _owner_name(d)
            by_owner.setdefault(owner, []).append(d)

        for owner in sorted(by_owner.keys()):
            deals = by_owner[owner]
            lines.append(f"\n\U0001f464 *{owner}* ({len(deals)}):")
            for d in deals[:15]:
                nome = d.get("Deal_Name", "?")
                dias = d.get("_dias_parado", 0)
                lines.append(f"   • {nome} — *{dias}d* parado")
            if len(deals) > 15:
                lines.append(f"   _... e mais {len(deals) - 15}_")
    else:
        lines.append("   \u2705 Nenhum lead parado.")

    lines.append("")

    # --- Reunião Agendada vencida ---
    lines.append("━━━━━━━━━━━━━━━━━━━━━━━━")
    lines.append(f"\U0001f4c5 *Reuniões vencidas (data passada): {len(vencidas)}*")

    if vencidas:
        by_closer: dict[str, list] = {}
        for d in vencidas:
            closer = _owner_name(d)
            by_closer.setdefault(closer, []).append(d)

        for closer in sorted(by_closer.keys()):
            deals = by_closer[closer]
            lines.append(f"\n\U0001f464 *{closer}* ({len(deals)}):")
            for d in deals[:15]:
                nome = d.get("Deal_Name", "?")
                sdr = _sdr_name(d)
                status = d.get("_status_reuniao", "")
                hora = d.get("_hora_reuniao_fmt", "")
                detail = f"{hora} — {status}" if hora else status
                lines.append(f"   • {nome} — {detail}  _(SDR: {sdr})_")
            if len(deals) > 15:
                lines.append(f"   _... e mais {len(deals) - 15}_")
    else:
        lines.append("   \u2705 Nenhuma reunião vencida.")

    return "\n".join(lines)


# -----------------------------------------------------------------
# Send
# -----------------------------------------------------------------

def send_report() -> str:
    zoho = _get_zoho()

    stale = _fetch_stale_novo_deal(zoho)
    vencidas = _fetch_reuniao_vencida(zoho)

    message = build_message(stale, vencidas)

    webhook_url = (
        os.environ.get("PIPELINE_REPORT_WEBHOOK_URL")
        or os.environ.get("SLACK_WEBHOOK_URL")
    )
    if not webhook_url:
        raise RuntimeError("SLACK_WEBHOOK_URL não configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Stale leads report enviado.")
    return message


# -----------------------------------------------------------------
# Vercel handler
# -----------------------------------------------------------------

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            msg = send_report()
            self._respond(200, f"Enviado.\n\n{msg}")
        except Exception as exc:
            logger.exception("Erro no stale leads report")
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
