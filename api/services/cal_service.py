"""Cal.com service — show-up/no-show alerts + daily report.

Webhook events:
  MEETING_ENDED → real-time show-up/no-show notification

Daily report (cron 20h BRT):
  Fetches today's bookings from Cal.com API, lists show-ups vs no-shows.
"""

import os
import logging
from datetime import datetime, timedelta, timezone

import requests

from api.config import (
    CAL_API_KEY_VAR,
    CAL_SLACK_WEBHOOK_URL_VAR,
    CLOSERS,
    SDRS,
)
from api.services.slack_service import SlackSendError

logger = logging.getLogger(__name__)

_ALL_TEAM = {}
_ALL_TEAM.update(CLOSERS)
_ALL_TEAM.update(SDRS)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _get_webhook_url() -> str:
    url = os.environ.get(CAL_SLACK_WEBHOOK_URL_VAR)
    if not url:
        raise SlackSendError(
            f"Environment variable '{CAL_SLACK_WEBHOOK_URL_VAR}' is not set."
        )
    return url


def _send_to_slack(blocks: list[dict], fallback_text: str = "Cal.com update") -> None:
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


def _extract_name(payload: dict, key: str = "name") -> str:
    """Extract attendee/client name from Cal.com payload responses."""
    responses = payload.get("responses", {})
    if isinstance(responses, dict):
        val = responses.get(key, {})
        if isinstance(val, dict):
            return val.get("value", "")
        return str(val) if val else ""
    return ""


def _extract_closer(payload: dict) -> str:
    """Extract closer/organizer name from payload."""
    # MEETING_ENDED has flat structure, BOOKING_CREATED has nested payload
    organizer = payload.get("organizer", {})
    if organizer:
        return organizer.get("name", "")

    user = payload.get("user", {})
    if user:
        return user.get("name", "")

    # Fall back to title parsing: "Sessão entre Closer e Cliente"
    title = payload.get("title", "")
    if " entre " in title:
        parts = title.split(" entre ", 1)[1]
        return parts.split(" e ")[0].strip()

    return ""


def _format_time_brt(iso_time: str) -> str:
    """Convert ISO time to BRT display string: '14:00'."""
    try:
        dt = datetime.fromisoformat(iso_time.replace("Z", "+00:00"))
        # UTC -> BRT (UTC-3)
        hour_brt = dt.hour - 3
        if hour_brt < 0:
            hour_brt += 24
        return f"{hour_brt:02d}:{dt.minute:02d}"
    except (ValueError, AttributeError):
        return iso_time[:16] if iso_time else ""


def _get_attendee_no_show(payload: dict) -> bool:
    """Check if any attendee is marked as no-show."""
    attendees = payload.get("attendees", [])
    for att in attendees:
        if att.get("noShow", False):
            return True
    return False


def _get_attendee_names(payload: dict) -> list[str]:
    """Get list of attendee names from payload."""
    attendees = payload.get("attendees", [])
    return [a.get("name", a.get("email", "")) for a in attendees if a.get("name") or a.get("email")]


# ---------------------------------------------------------------------------
# Slack block builders
# ---------------------------------------------------------------------------

def _build_meeting_ended_blocks(payload: dict) -> list[dict]:
    """Blocks for meeting ended — show-up or no-show."""
    client_name = _extract_name(payload)
    if not client_name:
        names = _get_attendee_names(payload)
        client_name = names[0] if names else "Cliente"

    closer = _extract_closer(payload)
    title = payload.get("title", "Sessão")
    start_time = _format_time_brt(payload.get("startTime", ""))
    is_recorded = payload.get("isRecorded", False)
    no_show = _get_attendee_no_show(payload)
    no_show_host = payload.get("noShowHost", False)

    # Determine status
    if no_show:
        status_emoji = "\U0001f534"  # red circle
        status_text = "NO-SHOW (Cliente)"
    elif no_show_host:
        status_emoji = "\U0001f7e0"  # orange circle
        status_text = "NO-SHOW (Host)"
    else:
        status_emoji = "\u2705"  # green check
        status_text = "SHOW-UP"

    header_text = f"{status_emoji} Reuniao Finalizada \u2014 {status_text}"

    blocks = [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": header_text,
                "emoji": True,
            },
        },
        {"type": "divider"},
        {
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*\U0001f464 Closer*\n{closer}"},
                {"type": "mrkdwn", "text": f"*\U0001f465 Cliente*\n{client_name}"},
                {"type": "mrkdwn", "text": f"*\U0001f552 Horario*\n{start_time}"},
                {"type": "mrkdwn", "text": f"*\U0001f3a5 Gravada*\n{'Sim' if is_recorded else 'Nao'}"},
            ],
        },
        {
            "type": "context",
            "elements": [{
                "type": "mrkdwn",
                "text": f"\U0001f4cb {title}",
            }],
        },
    ]

    return blocks


# ---------------------------------------------------------------------------
# Webhook handlers
# ---------------------------------------------------------------------------

def handle_meeting_ended(payload: dict) -> str:
    """Process MEETING_ENDED event — send show-up/no-show alert."""
    blocks = _build_meeting_ended_blocks(payload)
    no_show = _get_attendee_no_show(payload)
    status = "NO-SHOW" if no_show else "SHOW-UP"
    _send_to_slack(blocks, fallback_text=f"Reuniao finalizada: {status}")
    logger.info("Meeting ended notification sent: %s — %s", payload.get("title", ""), status)
    return f"meeting_ended_{status.lower()}"


def process_webhook(webhook_payload: dict) -> str:
    """Route a Cal.com webhook payload to the appropriate handler.

    Only MEETING_ENDED triggers a Slack notification.
    Other events are logged silently.
    """
    trigger = webhook_payload.get("triggerEvent", "")
    payload = webhook_payload.get("payload", webhook_payload)

    if trigger == "MEETING_ENDED":
        return handle_meeting_ended(payload)
    else:
        logger.info("Cal.com event received (no notification): %s", trigger)
        return f"logged:{trigger}"


# ---------------------------------------------------------------------------
# Daily report (cron 20h BRT)
# ---------------------------------------------------------------------------

_BRT = timezone(timedelta(hours=-3))


def _fetch_todays_bookings() -> list[dict]:
    """Fetch all bookings for today (BRT) from Cal.com API."""
    from api.infrastructure.cal_client import list_bookings

    now_brt = datetime.now(_BRT)
    today_str = now_brt.strftime("%Y-%m-%d")

    all_bookings = []
    for status in ("upcoming", "past", "cancelled"):
        try:
            bookings = list_bookings(take=100, status=status)
            for b in bookings:
                start = b.get("startTime", "")[:10]
                if start == today_str:
                    b["_cal_status"] = status
                    all_bookings.append(b)
        except Exception as exc:
            logger.warning("Failed to fetch %s bookings: %s", status, exc)

    return all_bookings


def build_daily_report() -> str:
    """Build and send the daily show-up/no-show report to Slack.

    Called by cron at 23h UTC (20h BRT).
    """
    now_brt = datetime.now(_BRT)
    today_label = now_brt.strftime("%d/%m/%Y")

    bookings = _fetch_todays_bookings()

    if not bookings:
        logger.info("No bookings found for today. Skipping daily report.")
        return "no_bookings"

    # Classify bookings
    show_ups = []
    no_shows = []
    cancelled = []
    pending = []

    for b in bookings:
        cal_status = b.get("_cal_status", "")
        title = b.get("title", "Sessão")
        start_time = _format_time_brt(b.get("startTime", ""))
        name = b.get("responses", {}).get("name", "")
        if isinstance(name, dict):
            name = name.get("value", "")
        if not name:
            attendees = b.get("attendees", [])
            name = attendees[0].get("name", "") if attendees else ""
        name = name or "Cliente"

        # Extract closer from title
        closer = ""
        t = b.get("title", "")
        if " entre " in t:
            closer = t.split(" entre ", 1)[1].split(" e ")[0].strip()

        entry = f"{start_time} | {closer or 'N/A':12} | {name}"

        booking_status = str(b.get("status", "")).upper()
        is_cancelled = (
            cal_status == "cancelled"
            or booking_status in ("CANCELLED", "CANCELED", "REJECTED")
            or b.get("rescheduled", False)
        )

        if is_cancelled:
            cancelled.append(entry)
        elif cal_status == "past":
            show_ups.append(entry)
        else:
            pending.append(entry)

    total = len(bookings)
    show_count = len(show_ups)
    noshow_count = len(no_shows)
    cancel_count = len(cancelled)
    pending_count = len(pending)
    show_rate = round(show_count / max(show_count + noshow_count, 1) * 100)

    # Build blocks
    blocks = [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": f"\U0001f4ca Relatorio de Reunioes \u2014 {today_label}",
                "emoji": True,
            },
        },
        {"type": "divider"},
        {
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*\U0001f4c5 Total agendadas*\n{total}"},
                {"type": "mrkdwn", "text": f"*\u2705 Show-up*\n{show_count}"},
                {"type": "mrkdwn", "text": f"*\U0001f534 No-show*\n{noshow_count}"},
                {"type": "mrkdwn", "text": f"*\u274c Canceladas*\n{cancel_count}"},
            ],
        },
        {
            "type": "context",
            "elements": [{
                "type": "mrkdwn",
                "text": f"\U0001f3af *Taxa de show-up: {show_rate}%*",
            }],
        },
        {"type": "divider"},
    ]

    # Show-ups section
    if show_ups:
        lines = "\n".join(f"\u2705 {s}" for s in show_ups)
        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"*Reunioes realizadas:*\n{lines}"},
        })

    # No-shows section
    if no_shows:
        lines = "\n".join(f"\U0001f534 {s}" for s in no_shows)
        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"*No-shows:*\n{lines}"},
        })

    # Cancelled section
    if cancelled:
        lines = "\n".join(f"\u274c {s}" for s in cancelled)
        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"*Cancelamentos:*\n{lines}"},
        })

    # Pending (not yet concluded)
    if pending:
        lines = "\n".join(f"\u23f3 {s}" for s in pending)
        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"*Pendentes:*\n{lines}"},
        })

    _send_to_slack(blocks, fallback_text=f"Relatorio de reunioes {today_label}")
    logger.info("Daily Cal.com report sent: %d bookings", total)
    return "report_sent"
