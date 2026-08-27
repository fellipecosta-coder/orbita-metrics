"""API endpoint — Hub aggregator that calls all 5 sector summary endpoints in parallel."""

import json
import os
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests

# ── Config ──────────────────────────────────────────────────────────────────

SECTORS = ["comercial", "marketing", "rh", "produto", "eventos"]

# ── Cache ───────────────────────────────────────────────────────────────────

_CACHE_TTL = 120  # 2 minutes — shorter since it aggregates
_cache = {"data": None, "timestamp": 0}

# ── Core ────────────────────────────────────────────────────────────────────


def _get_base_url():
    """Determine base URL: use VERCEL_URL if deployed, else localhost."""
    vercel_url = os.environ.get("VERCEL_URL")
    if vercel_url:
        # VERCEL_URL doesn't include protocol
        if not vercel_url.startswith("http"):
            vercel_url = f"https://{vercel_url}"
        return vercel_url
    return "http://localhost:3000"


def _fetch_sector(sector, base_url, timeout=25):
    """Fetch a single sector summary. Returns (sector, data_or_error)."""
    url = f"{base_url}/api/{sector}_summary"
    try:
        resp = requests.get(url, timeout=timeout)
        resp.raise_for_status()
        return sector, resp.json()
    except requests.exceptions.Timeout:
        return sector, {"error": f"Timeout fetching {sector}_summary"}
    except requests.exceptions.ConnectionError:
        return sector, {"error": f"Connection error fetching {sector}_summary"}
    except Exception as e:
        return sector, {"error": f"Error fetching {sector}_summary: {str(e)}"}


def _compute():
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]

    base_url = _get_base_url()
    results = {}

    with ThreadPoolExecutor(max_workers=5) as executor:
        futures = {
            executor.submit(_fetch_sector, sector, base_url): sector
            for sector in SECTORS
        }
        for future in as_completed(futures):
            sector, data = future.result()
            results[sector] = data

    result = {
        **results,
        "timestamp": (datetime.utcnow() - timedelta(hours=3)).strftime("%d/%m/%Y %H:%M:%S"),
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
