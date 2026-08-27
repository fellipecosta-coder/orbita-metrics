"""Relatório diário: chats com última mensagem do lead sem resposta da SDR.

Identifica conversas abertas onde o lead enviou a última mensagem e
classifica por relevância (interesse claro, avaliar, genérica).

Roda via GitHub Actions ou manualmente.
"""

import os
import sys
import requests
import time
from datetime import datetime, timezone, timedelta
from collections import defaultdict
from http.server import BaseHTTPRequestHandler
from dotenv import load_dotenv

load_dotenv()

import logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
UMBLER_BASE = "https://app-utalk.umbler.com/api"
ORG_ID = "aTBZKmY9Efgw_lLY"

SHEET_URL = "https://docs.google.com/spreadsheets/d/1DemoOrbitaPlanilhaFicticiaExemplo000000000"

PALAVRAS_INTERESSE = [
    "como funciona", "quanto custa", "valor", "preço", "quero", "interesse",
    "me explica", "pode me", "gostaria", "agendar", "disponível", "horário",
    "sim", "pode ser", "combinado", "tudo bem", "bom dia", "boa tarde",
    "boa noite", "olá", "oi", "oii", "obrigad", "informaç", "dúvida",
    "retorno", "chamada", "ligar", "pode falar", "manda", "falar",
    "pode ligar", "estou on", "podemos", "amanhã", "continuar",
    "vou ver", "vou abrir", "vou conferir",
]

PALAVRAS_SEM_ACAO = [
    "não tenho interesse", "não quero", "cancelar", "remov", "sair",
    "não preciso", "parar", "bloquear", "já comprei", "já tenho",
]


def _headers():
    token = os.environ.get("UMBLER_API_TOKEN", "")
    return {"Authorization": f"Bearer {token}"}


def _parse_brt(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(BRT)
    except:
        return None


def _classificar(msg: str) -> str:
    m = msg.lower().strip()
    if not m or len(m) < 2:
        return "vazio"
    for p in PALAVRAS_SEM_ACAO:
        if p in m:
            return "sem_acao"
    for p in PALAVRAS_INTERESSE:
        if p in m:
            return "interesse"
    if len(m) <= 5:
        return "curta"
    return "avaliar"


def _insight(msg: str, cls: str) -> str:
    """Gera insight curto sobre a mensagem."""
    m = msg.lower().strip()
    if cls == "sem_acao":
        return "Sem ação necessária"

    if "valor" in m or "preço" in m or "quanto custa" in m or "pagamento" in m:
        return "🔥 Perguntando preço — lead quente"
    if "pode ligar" in m or "ligar" in m or "chamada" in m:
        return "📞 Pediu ligação — retornar urgente"
    if "agendar" in m or "horário" in m or "amanhã" in m or "pode ser" in m:
        return "📅 Quer agendar — confirmar horário"
    if "estou on" in m or "disponível" in m or "pode falar" in m:
        return "⚡ Estava disponível — recontatar"
    if "continuar" in m or "podemos" in m:
        return "💬 Quer continuar conversa"
    if "reunião" in m or "trabalho" in m or "ocupad" in m:
        return "⏰ Estava ocupado — tentar novamente"
    if "obrigad" in m or "vou ver" in m or "vou conferir" in m or "vou abrir" in m:
        return "👀 Engajado — fazer follow-up"
    if "olá" in m or "oi" in m or "bom dia" in m or "boa tarde" in m or "boa noite" in m:
        return "👋 Saudação — iniciar abordagem"
    if "sim" in m or "ok" in m or "tudo bem" in m:
        return "✅ Confirmou — dar sequência"

    if cls == "interesse":
        return "💡 Demonstrou interesse"
    if cls == "avaliar":
        return "❓ Avaliar contexto"
    return ""


def buscar_chats_sem_resposta() -> list[dict]:
    """Busca chats onde a última mensagem é do lead (Contact)."""
    sem_resposta = []
    seen_phones = set()
    page = 1

    while page <= 10:
        try:
            r = requests.get(
                f"{UMBLER_BASE}/v1/chats",
                params={"organizationId": ORG_ID, "limit": 250, "order": "desc", "page": page},
                headers=_headers(), timeout=15,
            )
        except:
            break
        if r.status_code != 200:
            break
        data = r.json()
        chats = data if isinstance(data, list) else data.get("items", data.get("data", []))
        if not chats:
            break

        for ch in chats:
            lm = ch.get("lastMessage", {}) or {}
            if lm.get("source") != "Contact":
                continue

            contact = ch.get("contact", {}) or {}
            phone = contact.get("phoneNumber", "")
            if phone in seen_phones:
                continue
            seen_phones.add(phone)

            lm_text = lm.get("text", "") or lm.get("content", "") or ""
            lm_date = _parse_brt(lm.get("eventAtUTC") or lm.get("createdAtUTC"))
            cls = _classificar(lm_text)

            # Pular msgs sem relevância
            if cls in ("sem_acao", "vazio", "curta"):
                continue

            # Identificar responsável: membro > canal > setor
            atendente = None
            om = ch.get("organizationMember") or {}
            if isinstance(om, dict) and om.get("name"):
                atendente = om["name"]
            if not atendente:
                for mh in ch.get("organizationMemberHistory", []):
                    mb = mh.get("organizationMember", {}) if isinstance(mh, dict) else {}
                    if isinstance(mb, dict) and mb.get("name"):
                        atendente = mb["name"]
                        break
            if not atendente:
                # Fallback: nome do canal indica a SDR
                channel = ch.get("channel", {}) or {}
                ch_name = channel.get("name", "") if isinstance(channel, dict) else ""
                canal_map = {
                    "Livia": "Lívia Souza", "Lívia": "Lívia Souza",
                    "Ana Carolina": "Ana Carolina", "Ana/Lívia": "Ana Carolina / Lívia",
                    "Julia": "Julia Rocha",
                    "Vitória": "Vitória Camargo", "Vitoria": "Vitória Camargo",
                    "Helena": "Helena Bracco", "Marina": "Marina Rocha",
                    "João Pedro": "João Pedro Nunes",
                }
                for key, sdr in canal_map.items():
                    if key in ch_name:
                        atendente = sdr
                        break
            if not atendente:
                sector = ch.get("sector", {}) or {}
                atendente = sector.get("name", "(não atribuído)")

            sem_resposta.append({
                "name": contact.get("name", "(sem nome)"),
                "phone": phone,
                "msg": lm_text[:150],
                "date": lm_date,
                "cls": cls,
                "insight": _insight(lm_text, cls),
                "atendente": atendente or "(não atribuído)",
            })

        page += 1
        time.sleep(0.1)

    return sem_resposta


def build_message(chats: list[dict]) -> str:
    agora = datetime.now(BRT)
    hoje = agora.date()

    # Separar por período
    h24 = []
    d7 = []
    for c in chats:
        if not c["date"]:
            continue
        diff = agora - c["date"]
        if diff.total_seconds() < 86400:
            h24.append(c)
        elif diff.days < 7:
            d7.append(c)

    total = len(h24) + len(d7)

    # Contagem por SDR
    by_sdr_24 = defaultdict(int)
    by_sdr_7d = defaultdict(int)
    for c in h24:
        by_sdr_24[c.get("atendente", "(não atribuído)")] += 1
    for c in d7:
        by_sdr_7d[c.get("atendente", "(não atribuído)")] += 1
    all_sdrs = sorted(set(list(by_sdr_24.keys()) + list(by_sdr_7d.keys())))

    # Leads prioritários (interesse nas últimas 24h)
    prioritarios = sorted(
        [c for c in h24 if c["cls"] == "interesse"],
        key=lambda x: x["date"], reverse=True,
    )

    lines = [
        f":rotating_light: *Leads sem resposta — {hoje.strftime('%d/%m/%Y')}*",
        "",
        f"*{total} leads* aguardando retorno",
        f"Últimas 24h: *{len(h24)}*  |  Últimos 7 dias: *{len(d7)}*",
        "",
        "```",
        f"{'Responsável':<28} {'24h':>4} {'7d':>4} {'Total':>5}",
        f"{'-'*45}",
    ]

    tt_24 = tt_7 = 0
    for sdr in all_sdrs:
        n24 = by_sdr_24.get(sdr, 0)
        n7 = by_sdr_7d.get(sdr, 0)
        lines.append(f"{sdr:<28} {n24:>4} {n7:>4} {n24+n7:>5}")
        tt_24 += n24
        tt_7 += n7
    lines.append(f"{'-'*45}")
    lines.append(f"{'Total':<28} {tt_24:>4} {tt_7:>4} {tt_24+tt_7:>5}")
    lines.append("```")

    # Prioritários
    if prioritarios:
        lines.append("")
        lines.append(f":red_circle: *{len(prioritarios)} leads com interesse (últimas 24h):*")
        for c in prioritarios[:10]:
            dt = c["date"].strftime("%d/%m %H:%M")
            att = c.get("atendente", "")
            lines.append(f"`{dt}` *{c['name']}* — {att}")
            lines.append(f"  _{c['msg'][:80]}_  → {c['insight']}")
        if len(prioritarios) > 10:
            lines.append(f"_... e mais {len(prioritarios) - 10}_")

    lines.append("")
    lines.append(f":link: <{SHEET_URL}|Abrir planilha>")

    return "\n".join(lines)


def generate_and_send() -> str:
    logger.info("Buscando chats sem resposta...")
    chats = buscar_chats_sem_resposta()
    logger.info("  %d chats encontrados", len(chats))

    if not chats:
        return "Nenhum chat aguardando resposta."

    message = build_message(chats)

    webhook_url = (
        os.environ.get("PIPELINE_REPORT_WEBHOOK_URL")
        or os.environ.get("SLACK_WEBHOOK_URL")
    )
    if not webhook_url:
        raise RuntimeError("SLACK_WEBHOOK_URL não configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Relatório enviado.")
    return message


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            msg = generate_and_send()
            self._respond(200, f"Enviado.\n\n{msg}")
        except Exception as exc:
            logger.exception("Erro no relatório de chats sem resposta")
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))


if __name__ == "__main__":
    print(generate_and_send())
