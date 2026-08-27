"""Comparecimentos via Zoho CRM — dados em tempo real.

Busca deals por Stage no Zoho CRM (Pipeline Comercial) e retorna
metricas de comparecimento, no-show, agendado, etc.
"""

import json
import os
import logging
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs

import requests

logger = logging.getLogger(__name__)

# Zoho OAuth2
ZOHO_CLIENT_ID = os.environ.get("ZOHO_CLIENT_ID", "")
ZOHO_CLIENT_SECRET = os.environ.get("ZOHO_CLIENT_SECRET", "")
ZOHO_REFRESH_TOKEN = os.environ.get("ZOHO_REFRESH_TOKEN", "")
ZOHO_DC = os.environ.get("ZOHO_DATA_CENTER", "com")

TOKEN_URL = f"https://accounts.zoho.{ZOHO_DC}/oauth/v2/token"
API_BASE = f"https://www.zohoapis.{ZOHO_DC}/crm/v2"

_token_cache = {"access_token": None, "expires_at": 0}
_data_cache = {"data": None, "timestamp": 0, "ttl": 300}

# Stage names exactly as in Zoho CRM (with accents)
STAGES = [
    "Reuni\u00e3o Agendada",    # Reunião Agendada
    "Compareceu",
    "N\u00e3o compareceu",       # Não compareceu
    "Em negocia\u00e7\u00e3o",   # Em negociação
    "Sinal/Entrada",
    "Ganho",
    "Perdido",
    "Aquecimento",
]

FIELDS = "id,Deal_Name,Stage,Created_Time,Executiva_de_Pre_Vendas,Executiva_de_Vendas,Owner,Pipeline"


def _get_token():
    now = _time.time()
    if _token_cache["access_token"] and now < _token_cache["expires_at"]:
        return _token_cache["access_token"]

    resp = requests.post(TOKEN_URL, data={
        "grant_type": "refresh_token",
        "client_id": ZOHO_CLIENT_ID,
        "client_secret": ZOHO_CLIENT_SECRET,
        "refresh_token": ZOHO_REFRESH_TOKEN,
    }, timeout=15)
    data = resp.json()
    if "access_token" not in data:
        raise RuntimeError(f"Zoho auth failed: {data}")

    _token_cache["access_token"] = data["access_token"]
    _token_cache["expires_at"] = now + data.get("expires_in", 3600) - 60
    return data["access_token"]


def _fetch_deals_by_stage(stage, date_from):
    """Busca deals por stage. Se date_from for passado, filtra por Modified_Time."""
    token = _get_token()
    headers = {"Authorization": f"Zoho-oauthtoken {token}"}
    all_deals = []
    page = 1

    while True:
        if date_from:
            criteria = f"((Stage:equals:{stage}) and (Modified_Time:greater_equal:{date_from}))"
        else:
            criteria = f"((Stage:equals:{stage}))"

        try:
            # Encode criteria as UTF-8 explicitly for Vercel runtime
            resp = requests.get(
                f"{API_BASE}/Deals/search",
                headers={**headers, "Content-Type": "application/json; charset=utf-8"},
                params={
                    "criteria": criteria.encode("utf-8").decode("utf-8"),
                    "page": str(page),
                    "per_page": "200",
                    "fields": FIELDS,
                },
                timeout=30,
            )
            if resp.status_code == 204 or not resp.text.strip():
                break
            data = resp.json()
            batch = data.get("data", [])
        except Exception as e:
            logger.warning(f"Zoho fetch stage '{stage}': {e}")
            break

        if not batch:
            break
        all_deals.extend(batch)
        if len(batch) < 200:
            break
        page += 1
        _time.sleep(0.2)

    return all_deals


def _fetch_all(year, month):
    now = _time.time()
    cache_key = f"{year}-{month}"
    if (_data_cache["data"] and
        _data_cache.get("key") == cache_key and
        (now - _data_cache["timestamp"]) < _data_cache["ttl"]):
        return _data_cache["data"]

    # Buscar todos os deals nos stages relevantes, sem filtro de data
    # (filtrar por data depois no Python — Zoho search com chars especiais + data falha)
    all_deals = []

    # Test auth first
    try:
        test_token = _get_token()
        auth_ok = bool(test_token)
    except Exception as e:
        auth_ok = False

    stage_log = []
    for stage in STAGES:
        deals = _fetch_deals_by_stage(stage, None)
        stage_log.append(f"{stage}: {len(deals)}")
        all_deals.extend(deals)
        _time.sleep(0.15)
    logger.info(f"Zoho auth={auth_ok}, stages: {', '.join(stage_log)}")

    # Dedup
    seen = set()
    unique = []
    for d in all_deals:
        if d["id"] not in seen:
            seen.add(d["id"])
            unique.append(d)

    # Filtrar por mes/ano usando Modified_Time
    from datetime import datetime as dt
    filtered = []
    for d in unique:
        mod = d.get("Modified_Time", "")
        if mod:
            try:
                mod_dt = dt.fromisoformat(mod[:19])
                if mod_dt.year == year and mod_dt.month == month:
                    filtered.append(d)
            except ValueError:
                pass

    _data_cache["data"] = filtered
    _data_cache["timestamp"] = now
    _data_cache["key"] = cache_key
    return filtered


def _extract_name(field_val):
    if isinstance(field_val, dict):
        return field_val.get("name", "")
    return str(field_val or "")


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            year = int(qs.get("year", [datetime.now().year])[0])
            month = int(qs.get("month", [datetime.now().month])[0])

            if not ZOHO_CLIENT_ID or not ZOHO_REFRESH_TOKEN:
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(json.dumps({"available": False, "reason": "zoho_credentials_missing"}).encode())
                return

            deals = _fetch_all(year, month)
            total = len(deals)

            if total == 0:
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                # Debug: show raw counts before date filter
                raw_stages = {}
                for d in deals:
                    s = d.get("Stage", "?")
                    raw_stages[s] = raw_stages.get(s, 0) + 1
                self.wfile.write(json.dumps({
                    "available": False, "reason": "no_deals_after_filter",
                    "debug": {
                        "total_raw": len(deals),
                        "total_after_dedup": total,
                        "year": year, "month": month,
                        "raw_stages": raw_stages,
                        "client_id_len": len(ZOHO_CLIENT_ID),
                        "refresh_len": len(ZOHO_REFRESH_TOKEN),
                    }
                }, ensure_ascii=False).encode("utf-8"))
                return

            # Count by stage
            stage_counts = {}
            for d in deals:
                s = d.get("Stage", "Outros")
                stage_counts[s] = stage_counts.get(s, 0) + 1

            # Categorize
            compareceu = stage_counts.get("Compareceu", 0) + stage_counts.get("Em negociação", 0) + stage_counts.get("Ganho", 0) + stage_counts.get("Sinal/Entrada", 0)
            no_show = stage_counts.get("Não compareceu", 0)
            agendado = stage_counts.get("Reunião Agendada", 0) + stage_counts.get("Aquecimento", 0)
            perdido = stage_counts.get("Perdido", 0)

            calls_realizadas = compareceu + no_show + perdido
            taxa = round(compareceu / calls_realizadas * 100, 1) if calls_realizadas > 0 else 0

            breakdown = []
            for label, count in [("Compareceu", compareceu), ("Não Compareceu", no_show), ("Agendado", agendado), ("Perdido", perdido)]:
                if count > 0:
                    breakdown.append({"status": label, "count": count, "pct": round(count / total * 100, 1)})

            # By closer
            by_closer = {}
            for d in deals:
                closer = _extract_name(d.get("Executiva_de_Vendas") or d.get("Owner"))
                if not closer.strip():
                    continue
                if closer not in by_closer:
                    by_closer[closer] = {"total": 0, "compareceu": 0, "no_show": 0}
                by_closer[closer]["total"] += 1
                stage = d.get("Stage", "")
                if stage in ("Compareceu", "Em negociação", "Ganho", "Sinal/Entrada"):
                    by_closer[closer]["compareceu"] += 1
                elif stage == "Não compareceu":
                    by_closer[closer]["no_show"] += 1

            by_closer_list = []
            for name, info in by_closer.items():
                calls = info["compareceu"] + info["no_show"]
                by_closer_list.append({
                    "name": name,
                    "total": info["total"],
                    "compareceu": info["compareceu"],
                    "no_show": info["no_show"],
                    "taxa": round(info["compareceu"] / calls * 100, 1) if calls > 0 else 0,
                })
            by_closer_list.sort(key=lambda x: x["taxa"], reverse=True)

            # By SDR
            by_sdr = {}
            for d in deals:
                sdr = _extract_name(d.get("Executiva_de_Pre_Vendas"))
                if not sdr.strip():
                    continue
                if sdr not in by_sdr:
                    by_sdr[sdr] = 0
                by_sdr[sdr] += 1
            by_sdr_list = [{"name": k, "count": v} for k, v in sorted(by_sdr.items(), key=lambda x: -x[1])]

            data = {
                "available": True,
                "source": "zoho_crm",
                "total": total,
                "calls_realizadas": calls_realizadas,
                "taxa_comparecimento": taxa,
                "breakdown": breakdown,
                "by_closer": by_closer_list,
                "by_sdr": by_sdr_list,
                "stages": [{"stage": k, "count": v} for k, v in sorted(stage_counts.items(), key=lambda x: -x[1])],
            }

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("zoho_comparecimentos error")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(exc)}).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
