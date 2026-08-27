"""Vercel serverless handler — Cal.com webhook receiver.

Receives real-time webhook events from Cal.com:
  BOOKING_CREATED, BOOKING_CANCELLED, MEETING_STARTED, MEETING_ENDED
and sends formatted show-up/no-show notifications to Slack.
"""

import json
import logging
from http.server import BaseHTTPRequestHandler

from api.services.cal_service import process_webhook
from api.services.slack_service import SlackSendError

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            if content_length == 0:
                self._respond(400, "Empty request body.")
                return

            body = self.rfile.read(content_length)
            payload = json.loads(body)

            result = process_webhook(payload)
            self._respond(200, f"Processed: {result}")

        except json.JSONDecodeError:
            logger.error("Invalid JSON in Cal.com webhook payload.")
            self._respond(400, "Invalid JSON.")
        except ValueError as exc:
            logger.error("Validation error: %s", exc)
            self._respond(400, str(exc))
        except SlackSendError as exc:
            logger.error("Slack send failed: %s", exc)
            self._respond(500, f"Slack error: {exc}")
        except Exception as exc:
            logger.error("Unexpected error: %s", exc, exc_info=True)
            self._respond(500, f"Error: {exc}")

    def do_GET(self):
        """Health check endpoint."""
        self._respond(200, "Cal.com webhook endpoint is active.")

    def _respond(self, status: int, message: str):
        self.send_response(status)
        self.send_header("Content-type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(message.encode("utf-8"))
