"""Vercel serverless handler — daily sync of Comparecimentos sheet.

Triggered daily at 06h BRT (09:00 UTC). Fetches all sessions from Zoho CRM
and updates the 'Comparecimentos' tab in Google Sheets.
"""

import logging
from http.server import BaseHTTPRequestHandler

from api.exportar_comparecimentos import main as sync_comparecimentos

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            sync_comparecimentos()
            self._respond(200, "Comparecimentos sincronizado com sucesso.")
        except Exception as exc:
            logger.error("Erro ao sincronizar Comparecimentos: %s", exc, exc_info=True)
            self._respond(500, f"Erro: {exc}")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
