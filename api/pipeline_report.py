"""Vercel serverless handler — daily commercial pipeline Slack report.

Triggered daily at 09h BRT (12:00 UTC) on weekdays.
Fetches all Pipeline - Comercial deals from Zoho CRM (March 2026+)
and sends a stage-by-stage summary to Slack.
"""

import logging
from http.server import BaseHTTPRequestHandler

from api.infrastructure.zoho_client import ZohoClient
from api.services.pipeline_report_service import send_pipeline_report

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            zoho = ZohoClient()
            send_pipeline_report(zoho)
            self._respond(200, "Pipeline report enviado.")
        except Exception as exc:
            logger.error("Erro ao enviar pipeline report: %s", exc, exc_info=True)
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
