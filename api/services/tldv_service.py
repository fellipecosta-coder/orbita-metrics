"""TL;DV service — processes webhook events and sends Slack notifications.

Groups meeting highlights by TL;DV topic, maps them to business categories,
and renders a clean Slack Block Kit notification focused on the client's
profile, pain points, financial situation, and deal outcome.
"""

import hashlib
import os
import re
import logging
from collections import defaultdict

import requests

from api.config import TLDV_SLACK_WEBHOOK_URL_VAR, CLOSERS, SDRS
from api.infrastructure.tldv_client import (
    get_meeting,
    get_highlights,
    get_transcript,
    TldvApiError,
)
from api.infrastructure.supabase_client import upsert, delete_where, SupabaseError
from api.services.slack_service import SlackSendError

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Date formatting
# ---------------------------------------------------------------------------

_WEEKDAYS_PT = {
    "Mon": "Segunda-feira", "Tue": "Terca-feira", "Wed": "Quarta-feira",
    "Thu": "Quinta-feira", "Fri": "Sexta-feira", "Sat": "Sabado", "Sun": "Domingo",
}
_MONTHS_PT = {
    "Jan": "Janeiro", "Feb": "Fevereiro", "Mar": "Marco", "Apr": "Abril",
    "May": "Maio", "Jun": "Junho", "Jul": "Julho", "Aug": "Agosto",
    "Sep": "Setembro", "Oct": "Outubro", "Nov": "Novembro", "Dec": "Dezembro",
}


def _parse_tldv_date(raw: str) -> str:
    """Parse TL;DV date string into 'Quinta-feira, 12 de Marco de 2026 as 17:25'.

    Input format: 'Thu Mar 12 2026 20:25:56 GMT+0000 (Coordinated Universal Time)'
    Adjusts UTC to BRT (UTC-3).
    """
    if not raw:
        return ""

    match = re.match(
        r"(\w{3})\s+(\w{3})\s+(\d{1,2})\s+(\d{4})\s+(\d{2}):(\d{2}):(\d{2})",
        raw.strip(),
    )
    if not match:
        return raw[:20]

    weekday_en, month_en, day, year = match.group(1), match.group(2), match.group(3), match.group(4)
    hour, minute = int(match.group(5)), int(match.group(6))

    # UTC -> BRT (UTC-3)
    hour_brt = hour - 3
    day_int = int(day)
    if hour_brt < 0:
        hour_brt += 24
        day_int -= 1

    weekday_pt = _WEEKDAYS_PT.get(weekday_en, weekday_en)
    month_pt = _MONTHS_PT.get(month_en, month_en)

    return f"{weekday_pt}, {day_int} de {month_pt} de {year} as {hour_brt:02d}:{minute:02d}"


# ---------------------------------------------------------------------------
# Participant identification
# ---------------------------------------------------------------------------

_ALL_TEAM = {}
_ALL_TEAM.update(CLOSERS)
_ALL_TEAM.update(SDRS)


def _identify_roles(meeting: dict) -> tuple[str, str]:
    """Identify Closer/SDR and Client from meeting participants.

    Returns (team_member_name, client_name).
    """
    organizer = meeting.get("organizer", {})
    invitees = meeting.get("invitees", [])

    all_people = []
    if organizer:
        all_people.append({
            "name": organizer.get("name", ""),
            "email": organizer.get("email", ""),
        })
    for inv in invitees:
        all_people.append({
            "name": inv.get("name", ""),
            "email": inv.get("email", ""),
        })

    team_member = None
    client = None

    for person in all_people:
        name = person["name"]
        email = person["email"].lower()
        is_team = False

        # Check by name
        for member_name, info in _ALL_TEAM.items():
            aliases = [a.lower() for a in info.get("aliases", [])]
            if name.lower() in aliases or name.lower() == member_name.lower():
                team_member = member_name
                is_team = True
                break

        # Check by email domain
        if not is_team and "orbitaedu.com.br" in email:
            team_member = name or email.split("@")[0].replace("_", " ").title()
            is_team = True

        if not is_team:
            # Extract client name from meeting title if name is empty
            client_name = name
            if not client_name:
                meeting_name = meeting.get("name", "")
                parts = re.split(r"\s+e\s+|\s+com\s+|\s+&\s+", meeting_name, flags=re.IGNORECASE)
                if len(parts) > 1:
                    client_name = parts[-1].strip()
                else:
                    client_name = email.split("@")[0].replace(".", " ").title() if email else "Cliente"
            client = client_name

    if not team_member:
        team_member = organizer.get("name", "Closer")
    if not client:
        client = "Cliente"

    return team_member, client



# ---------------------------------------------------------------------------
# Duration formatting
# ---------------------------------------------------------------------------

def _fmt_duration(seconds: float) -> str:
    total_min = int(seconds) // 60
    if total_min < 60:
        return f"{total_min}min"
    hours = total_min // 60
    mins = total_min % 60
    return f"{hours}h{mins:02d}min"


# ---------------------------------------------------------------------------
# Main message builder
# ---------------------------------------------------------------------------

_TOPIC_TO_CAT = {
    # Perfil / Contexto
    "contexto profissional": "perfil",
    "estrutura": "perfil",
    "operação": "perfil",
    "público": "perfil",
    "publico": "perfil",
    "posicionamento": "perfil",
    "metas": "perfil",
    "visão futura": "perfil",
    "visao futura": "perfil",
    "dinâmica de vendas": "perfil",
    "dinamica de vendas": "perfil",
    # Dores / Desafios
    "desafio": "dores",
    "dificuldade": "dores",
    "problema": "dores",
    "implicação": "dores",
    "implicacao": "dores",
    # SPIN "SITUAÇÃO" = background/context → perfil
    "situação": "perfil",
    "situacao": "perfil",
    # Financeiro
    "situação financeira": "financeiro",
    "situacao financeira": "financeiro",
    "financ": "financeiro",
    "investimento": "financeiro",
    "faturamento": "financeiro",
    # Resultado / Fechamento
    "proposta comercial": "resultado",
    "fechamento": "resultado",
    "conclusão": "resultado",
    "conclusao": "resultado",
    "condições de investimento": "resultado",
    "condicoes de investimento": "resultado",
}

# Tópicos não relevantes pro Slack (vão pro DB como "outros" pra completude).
_SLACK_EXCLUDE_TOPICS = [
    "mentoria", "metodologia", "diferencial", "plataforma",
    "programa de aceleração", "programa de aceleracao",
    "pontos fortes", "ponto forte",
    "rapport",
    "necessidade-payoff", "necessidade payoff",
    "estratégia de posicionamento", "estrategia de posicionamento",
]

_ACTION_KW = [
    "itens de ação", "itens de acao", "itens de acão",
    "action item", "próximo passo", "proximo passo",
]

_SORTED_TOPIC_RULES = sorted(_TOPIC_TO_CAT.items(), key=lambda x: -len(x[0]))


def classify_topic(title: str) -> str:
    """Classifica topic.title em categoria de negócio.

    Retorna: 'action' | 'perfil' | 'dores' | 'financeiro' | 'resultado' | 'outros'
    """
    if not title:
        return "outros"
    t = title.lower()
    if any(kw in t for kw in _ACTION_KW):
        return "action"
    if "informações pessoais" in t or "informacoes pessoais" in t:
        return "outros"
    if any(kw in t for kw in _SLACK_EXCLUDE_TOPICS):
        return "outros"
    for keyword, cat in _SORTED_TOPIC_RULES:
        if keyword in t:
            return cat
    return "outros"


def _build_slack_blocks(meeting: dict, highlights_data: dict = None) -> list[dict]:
    """Build Slack Block Kit blocks from TL;DV highlights grouped by topic."""
    name = meeting.get("name", "Reuniao sem titulo")
    url = meeting.get("url", "")
    duration = meeting.get("duration", 0)
    happened_at = meeting.get("happenedAt", "")
    date_str = _parse_tldv_date(happened_at)

    team_member, client = _identify_roles(meeting)

    # --- Group highlights by topic ---
    # {topic_title: [text1, text2, ...]}
    topics_grouped = defaultdict(list)
    topic_summaries = {}  # topic_title → summary (if available)
    action_texts = []
    total_points = 0

    if highlights_data:
        items = highlights_data.get("data", [])
        total_points = len(items)
        for h in items:
            topic = h.get("topic", {})
            title = topic.get("title", "").strip() or "Geral"
            summary = topic.get("summary", "")
            text = h.get("text", "")
            title_lower = title.lower()

            # Collect action items
            if any(kw in title_lower for kw in _ACTION_KW):
                action_texts.append(text)
                continue

            # Skip excluded topics (product/mentoria) e info pessoal
            if any(kw in title_lower for kw in _SLACK_EXCLUDE_TOPICS):
                continue
            if "informações pessoais" in title_lower or "informacoes pessoais" in title_lower:
                continue

            topics_grouped[title].append(text)
            if summary and summary != "No Summary" and title not in topic_summaries:
                topic_summaries[title] = summary

    # --- Map grouped topics into business categories ---
    biz = defaultdict(list)  # cat → [(topic_title, [texts])]

    for topic_title, texts in topics_grouped.items():
        cat = classify_topic(topic_title)
        # Slack só mostra perfil/dores/financeiro/resultado; "outros" cai em perfil
        if cat in ("outros", "action"):
            cat = "perfil"
        biz[cat].append((topic_title, texts))

    action_count = len(action_texts)

    # --- Build blocks ---
    blocks = [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": f"\u2728 Reuniao Gravada \u2014 {date_str}",
                "emoji": True,
            },
        },
        {"type": "divider"},
        {
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*\U0001f464 Closer/SDR*\n{team_member}"},
                {"type": "mrkdwn", "text": f"*\U0001f465 Cliente*\n{client}"},
                {"type": "mrkdwn", "text": f"*\u23f1\ufe0f Duracao*\n{_fmt_duration(duration)}"},
                {"type": "mrkdwn", "text": f"*\U0001f4cb Tipo de Sessao*\n{name}"},
            ],
        },
        {
            "type": "context",
            "elements": [{
                "type": "mrkdwn",
                "text": (
                    f"\U0001f4cc *{total_points} pontos identificados*  \u00b7  "
                    f"\u2705 *{action_count} action item(s)*"
                ),
            }],
        },
        {"type": "divider"},
    ]

    # Business sections — ordered by relevance
    _BIZ_SECTIONS = [
        ("perfil",     "\U0001f464 Perfil do Cliente"),
        ("dores",      "\U0001f534 Dores & Desafios"),
        ("financeiro", "\U0001f4b0 Situacao Financeira"),
        ("resultado",  "\U0001f3c1 Resultado / Fechamento"),
    ]

    for cat, label in _BIZ_SECTIONS:
        topic_groups = biz.get(cat, [])
        if not topic_groups:
            continue

        section_lines = [f"*{label}*"]
        for topic_title, texts in topic_groups:
            # Clean up emoji/symbols from topic titles
            clean_title = re.sub(r"[✅⚠️🎯💰🔴]", "", topic_title).strip()
            clean_title = re.sub(r"\s+", " ", clean_title)

            # Use summary if available, otherwise consolidate top texts
            summary = topic_summaries.get(topic_title)
            if summary:
                section_lines.append(f"\n_{clean_title}_")
                section_lines.append(summary)
            else:
                section_lines.append(f"\n_{clean_title}_")

            # Add top 2 key points per topic
            for t in texts[:2]:
                short = t[:120] + "..." if len(t) > 120 else t
                section_lines.append(f"\u2022 {short}")

        # Slack section text limit is 3000 chars
        text = "\n".join(section_lines)
        if len(text) > 2900:
            text = text[:2900] + "..."

        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": text},
        })

    # Action items
    if action_texts:
        bullets = []
        for a in action_texts[:5]:
            short = a[:100] + "..." if len(a) > 100 else a
            bullets.append(f"\u2022 {short}")
        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"*\U0001f3af Action Items*\n" + "\n".join(bullets)},
        })

    # Button
    if url:
        blocks.append({"type": "divider"})
        blocks.append({
            "type": "actions",
            "elements": [{
                "type": "button",
                "text": {
                    "type": "plain_text",
                    "text": "\u25b6\ufe0f  Assistir no TL;DV",
                    "emoji": True,
                },
                "url": url,
                "style": "primary",
            }],
        })

    return blocks


# ---------------------------------------------------------------------------
# Persistência no Supabase
# ---------------------------------------------------------------------------

def _meeting_to_row(meeting: dict, transcript_data: dict | None = None) -> dict:
    """Mapeia payload TL;DV → row da tabela `reunioes`."""
    team_member, client = _identify_roles(meeting)

    organizer = meeting.get("organizer") or {}
    invitees = meeting.get("invitees") or []
    cliente_email = ""
    for inv in invitees:
        email = (inv.get("email") or "").lower()
        if email and "orbitaedu.com.br" not in email:
            cliente_email = email
            break

    return {
        "id": meeting.get("id"),
        "nome": meeting.get("name") or "Reunião sem título",
        "data_reuniao": meeting.get("happenedAt"),
        "duracao_seg": int(meeting.get("duration") or 0),
        "closer_sdr": team_member,
        "cliente_nome": client,
        "cliente_email": cliente_email or None,
        "organizador_email": (organizer.get("email") or "").lower() or None,
        "template": meeting.get("template"),
        "url_tldv": meeting.get("url"),
        "transcript": transcript_data,
        "raw_payload": meeting,
    }


def _highlights_to_rows(meeting_id: str, highlights_data: dict | None) -> list[dict]:
    """Mapeia highlights TL;DV → rows da tabela `reunioes_pontos`."""
    if not highlights_data:
        return []
    rows: list[dict] = []
    for h in highlights_data.get("data") or []:
        topic = h.get("topic") or {}
        title = (topic.get("title") or "").strip()
        text = (h.get("text") or "").strip()
        if not text:
            continue
        # Highlights antigos do TL;DV não trazem `id` — gera determinístico
        # a partir de (meeting, topic, text) pra manter idempotência.
        ponto_id = h.get("id") or "h:" + hashlib.md5(
            f"{meeting_id}|{title}|{text}".encode("utf-8")
        ).hexdigest()[:24]
        rows.append({
            "id": ponto_id,
            "reuniao_id": meeting_id,
            "categoria": classify_topic(title),
            "topico": title or None,
            "topico_resumo": (topic.get("summary") or "").strip() or None,
            "texto": text,
            "timestamp_seg": int(h["startTime"]) if h.get("startTime") is not None else None,
        })
    return rows


def persist_meeting(
    meeting: dict,
    highlights_data: dict | None = None,
    transcript_data: dict | None = None,
) -> None:
    """Upsert da reunião + reset de pontos. Idempotente.

    Estratégia pra `reunioes_pontos`: DELETE WHERE reuniao_id + INSERT.
    Mais simples que diff, e o trigger recompõe `total_pontos` automaticamente.
    """
    meeting_id = meeting.get("id")
    if not meeting_id:
        logger.warning("persist_meeting: meeting sem id, ignorando")
        return

    upsert("reunioes", _meeting_to_row(meeting, transcript_data))

    rows = _highlights_to_rows(meeting_id, highlights_data)
    if highlights_data is not None:
        # Só apaga se temos highlights novos pra (re)inserir — evita zerar
        # pontos quando a chamada do TL;DV falhou.
        delete_where("reunioes_pontos", "reuniao_id", meeting_id)
        if rows:
            upsert("reunioes_pontos", rows)


def _safe_persist(meeting: dict, highlights_data, transcript_data=None) -> None:
    """Wrapper resiliente — falha de DB não derruba o webhook."""
    try:
        persist_meeting(meeting, highlights_data, transcript_data)
        logger.info("Reunião %s persistida no Supabase.", meeting.get("id"))
    except SupabaseError as exc:
        logger.error("Falha persistindo %s no Supabase: %s", meeting.get("id"), exc)


# ---------------------------------------------------------------------------
# Slack delivery
# ---------------------------------------------------------------------------

def _send_to_slack(blocks: list[dict], fallback_text: str = "Nova reuniao TL;DV") -> None:
    webhook_url = _get_webhook_url()
    response = requests.post(
        webhook_url,
        json={"text": fallback_text, "blocks": blocks},
        timeout=10,
    )
    if response.status_code != 200:
        raise SlackSendError(
            f"Slack returned {response.status_code}: {response.text}"
        )


def _get_webhook_url() -> str:
    url = os.environ.get(TLDV_SLACK_WEBHOOK_URL_VAR)
    if not url:
        raise SlackSendError(
            f"Environment variable '{TLDV_SLACK_WEBHOOK_URL_VAR}' is not set."
        )
    return url


# ---------------------------------------------------------------------------
# Webhook handlers
# ---------------------------------------------------------------------------

def handle_meeting_ready(event_data: dict) -> str:
    """Process a MeetingReady webhook event."""
    meeting_id = event_data.get("id")
    if not meeting_id:
        raise ValueError("Missing meeting id in webhook payload.")

    meeting = event_data
    highlights_data = None

    try:
        highlights_data = get_highlights(meeting_id)
    except TldvApiError as exc:
        logger.warning("Could not fetch highlights for %s: %s", meeting_id, exc)

    _safe_persist(meeting, highlights_data)

    blocks = _build_slack_blocks(meeting, highlights_data)
    _send_to_slack(blocks, fallback_text=meeting.get("name", "Nova reuniao TL;DV"))

    logger.info("Slack notification sent for meeting: %s", meeting_id)
    return "notification_sent"


def handle_transcript_ready(event_data: dict) -> str:
    """Process a TranscriptReady webhook event."""
    meeting_id = event_data.get("meetingId")
    if not meeting_id:
        raise ValueError("Missing meetingId in transcript webhook payload.")

    try:
        meeting = get_meeting(meeting_id)
    except TldvApiError as exc:
        logger.error("Could not fetch meeting %s: %s", meeting_id, exc)
        raise

    highlights_data = None
    try:
        highlights_data = get_highlights(meeting_id)
    except TldvApiError as exc:
        logger.warning("Could not fetch highlights for %s: %s", meeting_id, exc)

    transcript_data = None
    try:
        transcript_data = get_transcript(meeting_id)
    except TldvApiError as exc:
        logger.warning("Could not fetch transcript for %s: %s", meeting_id, exc)

    _safe_persist(meeting, highlights_data, transcript_data)

    blocks = _build_slack_blocks(meeting, highlights_data)
    _send_to_slack(blocks, fallback_text=meeting.get("name", "Nova reuniao TL;DV"))

    logger.info("Slack notification sent for transcript ready: %s", meeting_id)
    return "notification_sent"


def process_webhook(payload: dict) -> str:
    """Route a TL;DV webhook payload to the appropriate handler."""
    event = payload.get("event")
    data = payload.get("data", {})

    if event == "MeetingReady":
        return handle_meeting_ready(data)
    elif event == "TranscriptReady":
        return handle_transcript_ready(data)
    else:
        logger.warning("Unknown TL;DV webhook event: %s", event)
        return f"unknown_event:{event}"
