"""API endpoint — RH summary with hardcoded data for the Hub dashboard."""

import json
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta

# ── Hardcoded RH data ──────────────────────────────────────────────────────
# Mirrors RH_DATA from the main aja_metrics project.

RH_DATA = {
    "2025-12": {
        "ativos": 79, "admissoes": 5, "demissoes": 2, "turnover_rate": 2.5,
        "deslig_voluntario": 1, "deslig_involuntario": 1,
        "enps": 95, "meta_enps": 50,
        "time_to_fill_no_prazo": 4, "time_to_fill_fora": 1,
        "total_vidas_beneficios": 79, "starbem_utilizacao": 42.0,
    },
    "2026-01": {
        "ativos": 83, "admissoes": 6, "demissoes": 2, "turnover_rate": 2.4,
        "deslig_voluntario": 1, "deslig_involuntario": 1,
        "enps": 97, "meta_enps": 50,
        "time_to_fill_no_prazo": 5, "time_to_fill_fora": 1,
        "total_vidas_beneficios": 83, "starbem_utilizacao": 44.5,
    },
    "2026-02": {
        "ativos": 88, "admissoes": 7, "demissoes": 2, "turnover_rate": 2.3,
        "deslig_voluntario": 1, "deslig_involuntario": 1,
        "enps": 98, "meta_enps": 50,
        "time_to_fill_no_prazo": 5, "time_to_fill_fora": 0,
        "total_vidas_beneficios": 88, "starbem_utilizacao": 45.8,
    },
    "2026-03": {
        "ativos": 93, "admissoes": 8, "demissoes": 4, "turnover_rate": 4.3,
        "deslig_voluntario": 1, "deslig_involuntario": 3,
        "enps": 100, "meta_enps": 50,
        "time_to_fill_no_prazo": 6, "time_to_fill_fora": 0,
        "total_vidas_beneficios": 93, "starbem_utilizacao": 47.31,
    },
    "2026-04": {
        "ativos": 95, "admissoes": 4, "demissoes": 2, "turnover_rate": 2.1,
        "deslig_voluntario": 1, "deslig_involuntario": 1,
        "enps": 100, "meta_enps": 50,
        "time_to_fill_no_prazo": 3, "time_to_fill_fora": 0,
        "total_vidas_beneficios": 95, "starbem_utilizacao": 48.2,
    },
}

# ── Cache ───────────────────────────────────────────────────────────────────

_CACHE_TTL = 300
_cache = {"data": None, "timestamp": 0}

# ── Core ────────────────────────────────────────────────────────────────────


def _today_brt():
    return (datetime.utcnow() - timedelta(hours=3)).date()


def _compute():
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]

    today = _today_brt()
    key = f"{today.year}-{today.month:02d}"

    # Fallback to latest available month if current month not in data
    if key not in RH_DATA:
        available = sorted(RH_DATA.keys())
        key = available[-1] if available else None

    if not key or key not in RH_DATA:
        raise RuntimeError("No RH data available")

    data = dict(RH_DATA[key])

    # Build headcount trend (last 4 months)
    sorted_keys = sorted(RH_DATA.keys())
    idx = sorted_keys.index(key)
    trend_keys = sorted_keys[max(0, idx - 3):idx + 1]
    data["trend"] = [RH_DATA[k]["ativos"] for k in trend_keys]

    data["period"] = key
    data["last_updated"] = (datetime.utcnow() - timedelta(hours=3)).strftime("%d/%m/%Y %H:%M")

    _cache["data"] = data
    _cache["timestamp"] = _time.time()
    return data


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
