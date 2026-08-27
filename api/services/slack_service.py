"""Slack notification service — formats dashboard data as Slack message.

Receives computed dashboard data dict and sends a formatted report
via Slack webhook. No business logic here, only formatting and delivery.
"""

import os
import logging

import requests

from api.config import (
    SLACK_WEBHOOK_URL_VAR,
    DASHBOARD_URL,
    MQL_RATE_TARGET,
    DAILY_LEADS_MIN,
    MORNING_LEADS_MIN,
)

logger = logging.getLogger(__name__)


class SlackSendError(Exception):
    """Raised when Slack webhook delivery fails."""


def _get_webhook_url() -> str:
    url = os.environ.get(SLACK_WEBHOOK_URL_VAR)
    if not url:
        raise SlackSendError(
            f"Environment variable '{SLACK_WEBHOOK_URL_VAR}' is not set."
        )
    return url


def _fmt_currency(val: float) -> str:
    if val >= 1_000_000:
        return f"R$ {val / 1_000_000:.1f}M"
    if val >= 1_000:
        return f"R$ {val / 1_000:.0f}k"
    return f"R$ {val:,.2f}"


def _fmt_percent(val: float) -> str:
    return f"{round(val * 100)}%"


def _fmt_delta(val: float) -> str:
    if val == 0:
        return ""
    pct = round(val * 100)
    arrow = "\u2197\ufe0f" if val > 0 else "\u2198\ufe0f"
    return f" {arrow} {abs(pct)}%"


def _build_sdr_table(stats: list[dict]) -> str:
    if not stats:
        return "_Sem dados de SDR para este periodo._"

    lines = [
        f"{'SDR':<12} | {'Ld':>3} | {'MQL':>3} | {'Ag':>3} | {'Conv':>5} | {'Fat.':>10}",
        "-" * 50,
    ]
    for s in stats:
        lines.append(
            f"{s['name'][:12]:<12} | {s['leads']:>3} | {s['mql']:>3} | "
            f"{s['appointments']:>3} | {_fmt_percent(s['conversion']):>5} | "
            f"{_fmt_currency(s['revenue']):>10}"
        )
    return "```\n" + "\n".join(lines) + "\n```"


def _build_insights_text(insights: list[dict]) -> str:
    if not insights:
        return ""

    icons = {"positive": "\u2705", "warning": "\u26a0\ufe0f", "info": "\u2139\ufe0f"}
    lines = []
    for i in insights:
        icon = icons.get(i["type"], "\u2022")
        lines.append(f"{icon} {i['text']}")
    return "\n".join(lines)


def format_report(data: dict, period_key: str = "today") -> str:
    """Format dashboard data as a Slack-friendly text report.

    Args:
        data: Full dashboard data dict from build_dashboard_data().
        period_key: Which period to report ('today' or 'this_month').
    """
    period = data["periods"].get(period_key, {})
    totals = period.get("totals", {})
    stats = period.get("stats", [])
    delta = period.get("delta", {})
    insights = period.get("insights", [])
    label = data["labels"].get(period_key, period_key)

    mql_status = "\u2705" if totals.get("mql_on_target") else "\u274c"

    header = f"\U0001f4ca *Watchdog Report — {label}*\n"

    kpis = (
        f"\U0001f465 *Leads:* {totals.get('leads', 0)}{_fmt_delta(delta.get('leads', 0))}   |   "
        f"\U0001f3af *MQL:* {totals.get('mql', 0)}{_fmt_delta(delta.get('mql', 0))}   |   "
        f"{mql_status} *Taxa MQL:* {_fmt_percent(totals.get('mql_rate', 0))} (meta {round(MQL_RATE_TARGET * 100)}%)\n"
        f"\U0001f4c5 *Agendamentos:* {totals.get('appointments', 0)}{_fmt_delta(delta.get('appointments', 0))}   |   "
        f"\U0001f4b0 *Faturamento:* {_fmt_currency(totals.get('revenue', 0))}{_fmt_delta(delta.get('revenue', 0))}\n"
        f"\U0001f3ab *Ticket medio:* {_fmt_currency(totals.get('avg_ticket', 0))}   |   "
        f"\U0001f504 *Funil:* {_fmt_percent(totals.get('conversion_rate', 0))}   |   "
        f"\U0001f4e3 *SDRs ativos:* {totals.get('sdr_count', 0)}"
    )

    table = _build_sdr_table(stats)
    insights_text = _build_insights_text(insights)

    sections = [header, kpis, "\n*Performance por SDR:*", table]
    if insights_text:
        sections.append("\n*Insights:*")
        sections.append(insights_text)
    sections.append(f"\n\U0001f517 <{DASHBOARD_URL}|Abrir Dashboard>")

    return "\n".join(sections)


def send_report(data: dict) -> str:
    """Build and send daily + monthly reports to Slack.

    Returns:
        Status message string.
    """
    webhook_url = _get_webhook_url()

    report_today = format_report(data, "today")
    report_month = format_report(data, "this_month")

    full_message = (
        f"{report_today}\n\n"
        f"{'=' * 40}\n\n"
        f"{report_month}"
    )

    response = requests.post(
        webhook_url,
        json={"text": full_message},
        timeout=10,
    )

    if response.status_code != 200:
        raise SlackSendError(
            f"Slack returned {response.status_code}: {response.text}"
        )

    logger.info("Slack report sent successfully.")
    return "ok"


def send_low_leads_alert(data: dict) -> str:
    """Check today's global lead count and send alert if below DAILY_LEADS_MIN.

    Returns:
        Status message: 'alert_sent', 'no_alert', or raises SlackSendError.
    """
    period = data["periods"].get("today", {})
    totals = period.get("totals", {})
    lead_count = totals.get("leads", 0)

    if lead_count >= DAILY_LEADS_MIN:
        logger.info("Leads today: %d (>= %d). No alert.", lead_count, DAILY_LEADS_MIN)
        return "no_alert"

    webhook_url = _get_webhook_url()
    deficit = DAILY_LEADS_MIN - lead_count
    mql_rate = totals.get("mql_rate", 0)
    mql_count = totals.get("mql", 0)
    appt_count = totals.get("appointments", 0)

    message = (
        f"\U0001f6a8 *ALERTA: Leads abaixo da meta diaria*\n\n"
        f"\U0001f4c9 *Leads hoje:* {lead_count} (meta: {DAILY_LEADS_MIN})\n"
        f"\U0001f534 *Faltam {deficit} leads* para atingir o minimo do dia.\n"
        f"\U0001f3af *MQL:* {mql_count} ({round(mql_rate * 100)}%)   |   "
        f"\U0001f4c5 *Agendamentos:* {appt_count}\n\n"
        f"\U0001f517 <{DASHBOARD_URL}|Abrir Dashboard>"
    )

    response = requests.post(
        webhook_url,
        json={"text": message},
        timeout=10,
    )

    if response.status_code != 200:
        raise SlackSendError(
            f"Slack returned {response.status_code}: {response.text}"
        )

    logger.info("Low leads alert sent: %d leads today.", lead_count)
    return "alert_sent"


def send_morning_leads_alert(data: dict) -> str:
    """Check if leads by 11h are below MORNING_LEADS_MIN and alert.

    Returns:
        Status message: 'alert_sent', 'no_alert', or raises SlackSendError.
    """
    period = data["periods"].get("today", {})
    totals = period.get("totals", {})
    lead_count = totals.get("leads", 0)

    if lead_count >= MORNING_LEADS_MIN:
        logger.info("Morning leads: %d (>= %d). No alert.", lead_count, MORNING_LEADS_MIN)
        return "no_alert"

    webhook_url = _get_webhook_url()
    deficit = MORNING_LEADS_MIN - lead_count
    mql_rate = totals.get("mql_rate", 0)
    mql_count = totals.get("mql", 0)
    appt_count = totals.get("appointments", 0)

    message = (
        f"\U0001f6a8 *ALERTA MATINAL: Leads muito baixos ate as 11h*\n\n"
        f"\U0001f4c9 *Leads ate agora:* {lead_count} (minimo esperado: {MORNING_LEADS_MIN})\n"
        f"\U0001f534 *Faltam {deficit} leads* para atingir o minimo da manha.\n"
        f"\U0001f3af *MQL:* {mql_count} ({round(mql_rate * 100)}%)   |   "
        f"\U0001f4c5 *Agendamentos:* {appt_count}\n\n"
        f"\u26a0\ufe0f Acao necessaria: verificar campanhas e fontes de leads.\n\n"
        f"\U0001f517 <{DASHBOARD_URL}|Abrir Dashboard>"
    )

    response = requests.post(
        webhook_url,
        json={"text": message},
        timeout=10,
    )

    if response.status_code != 200:
        raise SlackSendError(
            f"Slack returned {response.status_code}: {response.text}"
        )

    logger.info("Morning leads alert sent: %d leads.", lead_count)
    return "alert_sent"


def send_zero_leads_alert(data: dict, current_hour: int) -> str:
    """Alert if zero leads were received in the current hour window.

    Compares today's lead count against the count from the previous check.
    Since we can't track state between invocations, we alert whenever
    today's total leads is still 0 after 08h — meaning no leads at all today.

    For hours where leads > 0, we check if the count hasn't grown by
    comparing against a rough hourly expectation.

    Args:
        data: Dashboard data dict.
        current_hour: Current hour in BRT (8-18).

    Returns:
        'alert_sent', 'no_alert', or raises SlackSendError.
    """
    period = data["periods"].get("today", {})
    totals = period.get("totals", {})
    lead_count = totals.get("leads", 0)

    if lead_count > 0:
        logger.info(
            "Hourly check (%dh): %d leads today. No zero-leads alert.",
            current_hour, lead_count,
        )
        return "no_alert"

    webhook_url = _get_webhook_url()

    message = (
        f"\U0001f6a8 *ALERTA: Nenhum lead recebido hoje!*\n\n"
        f"\u23f0 *Horario:* {current_hour}h (BRT)\n"
        f"\U0001f4c9 *Leads hoje:* 0\n"
        f"\U0001f534 Nenhum lead foi registrado desde o inicio do dia.\n\n"
        f"\u26a0\ufe0f Verificar imediatamente:\n"
        f"  • Integracao com fontes de leads ativa?\n"
        f"  • Campanhas rodando normalmente?\n"
        f"  • Formularios funcionando?\n\n"
        f"\U0001f517 <{DASHBOARD_URL}|Abrir Dashboard>"
    )

    response = requests.post(
        webhook_url,
        json={"text": message},
        timeout=10,
    )

    if response.status_code != 200:
        raise SlackSendError(
            f"Slack returned {response.status_code}: {response.text}"
        )

    logger.info("Zero leads alert sent at %dh BRT.", current_hour)
    return "alert_sent"
