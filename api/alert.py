"""Vercel serverless handler — low leads alert cron endpoint.

Triggered daily at 17h BRT. Checks if today's lead count is below
the minimum threshold and sends a Slack alert if so.
"""

import logging
from http.server import BaseHTTPRequestHandler

from api.infrastructure.sheets_client import fetch_all_sheets, SheetsConnectionError
from api.services.stats_service import build_dashboard_data
from api.services.slack_service import send_low_leads_alert, SlackSendError

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            leads, appointments, sales = fetch_all_sheets()
            data = build_dashboard_data(leads, appointments, sales)
            result = send_low_leads_alert(data)
            self._respond(200, f"Alert check: {result}")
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
