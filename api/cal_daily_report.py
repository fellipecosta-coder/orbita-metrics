"""Vercel serverless handler — Cal.com daily show-up/no-show report.

Triggered by cron at 23h UTC (20h BRT) to send a summary of
today's meetings: show-ups, no-shows, and cancellations.
"""

import logging
from http.server import BaseHTTPRequestHandler

from api.services.cal_service import build_daily_report
from api.services.slack_service import SlackSendError

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            result = build_daily_report()
            self._respond(200, f"Daily report: {result}")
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
