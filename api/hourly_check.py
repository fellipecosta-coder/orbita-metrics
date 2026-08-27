"""Vercel serverless handler — hourly zero-leads check.

Runs every hour from 08h-18h BRT (Mon-Fri). Alerts if no leads
have been received today.
"""

import logging
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler

from api.infrastructure.sheets_client import fetch_all_sheets, SheetsConnectionError
from api.services.stats_service import build_dashboard_data
from api.services.slack_service import send_zero_leads_alert, SlackSendError

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            current_hour = datetime.now(BRT).hour
            leads, appointments, sales = fetch_all_sheets()
            data = build_dashboard_data(leads, appointments, sales)
            result = send_zero_leads_alert(data, current_hour)
            self._respond(200, f"Hourly check ({current_hour}h BRT): {result}")
        except SheetsConnectionError as exc:
            logger.error("Sheets connection failed: %s", exc)
            self._respond(500, f"Sheets error: {exc}")
        except SlackSendError as exc:
            logger.error("Slack send failed: %s", exc)
            self._respond(500, f"Slack error: {exc}")
        except Exception as exc:
            logger.error("Unexpected error: %s", exc, exc_info=True)
            self._respond(500, f"Error: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
