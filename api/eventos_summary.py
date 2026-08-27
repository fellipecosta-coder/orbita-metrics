"""API endpoint — eventos summary (placeholder/mock) for the Hub dashboard."""

import json
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta

# ── Cache ───────────────────────────────────────────────────────────────────

_CACHE_TTL = 300
_cache = {"data": None, "timestamp": 0}

# ── Core ────────────────────────────────────────────────────────────────────


def _compute():
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]

    today = (datetime.utcnow() - timedelta(hours=3)).date()

    result = {
        "proximo_evento": "Imersao Órbita - Maio 2026",
        "ingressos_vendidos": 342,
        "capacidade": 500,
        "ocupacao": 68.4,
        "receita": 171000,
        "ticket_medio": 500,
        "eventos_realizados_ytd": 3,
        "receita_ytd": 485000,
        "trend": [120, 180, 342],
        "source": "placeholder",
        "period": f"{today.year}-{today.month:02d}",
        "last_updated": (datetime.utcnow() - timedelta(hours=3)).strftime("%d/%m/%Y %H:%M"),
    }

    _cache["data"] = result
    _cache["timestamp"] = _time.time()
    return result


# ── Handler ─────────────────────────────────────────────────────────────────


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            result = _compute()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(json.dumps(result, ensure_ascii=False).encode())
        except Exception as e:
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(e)}).encode())

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
