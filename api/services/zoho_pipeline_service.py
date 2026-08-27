"""Zoho CRM Pipeline Service — COQL-first, search-fallback.

Fetches all deals for a given month using Created_Time.
Handles pagination, rate limits, retry, and caching.
"""

import os
import time
import logging
from datetime import datetime, timedelta

import requests

logger = logging.getLogger(__name__)

# ── Auth ────────────────────────────────────────────────────────────

_DC = os.environ.get("ZOHO_DATA_CENTER", "com")
_TOKEN_URL = f"https://accounts.zoho.{_DC}/oauth/v2/token"
_API_BASE = f"https://www.zohoapis.{_DC}/crm/v7"

_token_cache = {"access_token": None, "expires_at": 0.0}


def _get_token():
    now = time.time()
    if _token_cache["access_token"] and now < _token_cache["expires_at"]:
        return _token_cache["access_token"]

    resp = requests.post(_TOKEN_URL, data={
        "grant_type": "refresh_token",
        "client_id": os.environ.get("ZOHO_CLIENT_ID", ""),
        "client_secret": os.environ.get("ZOHO_CLIENT_SECRET", ""),
        "refresh_token": os.environ.get("ZOHO_REFRESH_TOKEN", ""),
    }, timeout=15)
    data = resp.json()
    if "access_token" not in data:
        raise RuntimeError(f"Zoho auth failed: {data}")

    _token_cache["access_token"] = data["access_token"]
    _token_cache["expires_at"] = now + data.get("expires_in", 3600) - 60
    return data["access_token"]


def _headers():
    return {"Authorization": f"Zoho-oauthtoken {_get_token()}"}


# ── Rate-limited request with retry ────────────────────────────────

def _request_with_retry(method, url, max_retries=3, **kwargs):
    for attempt in range(max_retries):
        try:
            resp = method(url, **kwargs)
            if resp.status_code == 429:
                wait = 1.0 * (attempt + 1)
                logger.warning(f"Zoho 429 rate limit, waiting {wait}s")
                time.sleep(wait)
                continue
            if resp.status_code in (502, 503, 504):
                time.sleep(2.0)
                continue
            return resp
        except (requests.ConnectionError, requests.Timeout):
            time.sleep(2.0 * (attempt + 1))
    raise RuntimeError(f"Max retries ({max_retries}) exceeded for {url}")


# ── COQL fetch (preferred) ─────────────────────────────────────────

DEAL_FIELDS = (
    "id, Deal_Name, Stage, Created_Time, Modified_Time, Owner, "
    "Executiva_de_Pre_Vendas, Executiva_de_Vendas, Pipeline, "
    "Amount, Hora_da_Reuni_o, Pontua_o_do_Lead, Closing_Date"
)

# Stage order for funnel display (real names from Zoho CRM)
ALL_STAGES = [
    "Novo Deal", "Pré-qualificação", "Aguardando contato",
    "Abordagem", "Conexão",
    "Reunião Agendada", "Compareceu", "Não compareceu",
    "Em negociação", "Sinal/Entrada", "Ganho",
    "Perdido", "Perdido - SDR", "Aquecimento",
    "Onboarding", "Pré-Renovação: 90 Dias",
]


def _fetch_coql(year, month):
    """Fetch all deals for a month using COQL (single query, paginated)."""
    start = f"{year}-{month:02d}-01T00:00:00+00:00"
    if month == 12:
        end = f"{year + 1}-01-01T00:00:00+00:00"
    else:
        end = f"{year}-{month + 1:02d}-01T00:00:00+00:00"

    query = (
        f"SELECT {DEAL_FIELDS} FROM Deals "
        f"WHERE Created_Time >= '{start}' AND Created_Time < '{end}' "
        f"LIMIT 200 OFFSET {{offset}}"
    )

    all_deals = []
    offset = 0

    for _ in range(50):  # max 10k deals
        q = query.format(offset=offset)
        resp = _request_with_retry(
            requests.post,
            f"{_API_BASE}/coql",
            headers={**_headers(), "Content-Type": "application/json"},
            json={"select_query": q},
            timeout=30,
        )

        if resp.status_code in (400, 401, 403):
            body = resp.json() if resp.text.strip() else {}
            body_str = str(body)
            if "OAUTH_SCOPE_MISMATCH" in body_str or "INVALID_QUERY" in body_str or "AUTHENTICATION_FAILURE" in body_str:
                logger.info(f"COQL not available ({resp.status_code}), falling back to search")
                return None  # Signal fallback
            raise RuntimeError(f"COQL error {resp.status_code}: {body}")

        if resp.status_code == 204 or not resp.text.strip():
            break

        data = resp.json()
        batch = data.get("data", [])
        if not batch:
            break

        all_deals.extend(batch)
        if not data.get("info", {}).get("more_records", False):
            break

        offset += 200
        time.sleep(0.2)

    return all_deals


# ── Search fallback (by Created_Time, no stage filter) ─────────────

def _fetch_search_by_date(year, month):
    """Fetch ALL deals created in a month using search by Created_Time.
    No stage filter — catches all stages regardless of naming.
    """
    date_from = f"{year}-{month:02d}-01T00:00:00-03:00"
    fields = DEAL_FIELDS.replace(" ", "")
    all_deals = []
    page = 1

    while True:
        resp = _request_with_retry(
            requests.get,
            f"{_API_BASE}/Deals/search",
            headers=_headers(),
            params={
                "criteria": f"(Created_Time:greater_equal:{date_from})",
                "page": str(page),
                "per_page": "200",
                "fields": fields,
            },
            timeout=30,
        )

        if resp.status_code == 204 or not resp.text.strip():
            break

        data = resp.json()
        batch = data.get("data", [])
        if not batch:
            break

        all_deals.extend(batch)

        if not data.get("info", {}).get("more_records", False):
            break
        page += 1
        time.sleep(0.2)

    # Filter by Created_Time month in Python (search only supports >= not <)
    filtered = []
    for d in all_deals:
        ct = d.get("Created_Time", "")
        if ct:
            try:
                dt = datetime.fromisoformat(ct[:19])
                if dt.year == year and dt.month == month:
                    filtered.append(d)
            except ValueError:
                pass

    logger.info(f"Search by date: {len(all_deals)} raw → {len(filtered)} filtered for {year}-{month:02d}")
    return filtered


# ── Main entry point ───────────────────────────────────────────────

_deal_cache = {"data": None, "timestamp": 0.0, "key": "", "ttl": 300}


def fetch_pipeline_month(year, month):
    """Fetch all pipeline deals for a month. COQL first, search fallback.
    Returns list of deal dicts. Cached for 5 min.
    """
    now = time.time()
    key = f"{year}-{month}"
    if (_deal_cache["data"] is not None and
        _deal_cache["key"] == key and
        (now - _deal_cache["timestamp"]) < _deal_cache["ttl"]):
        return _deal_cache["data"]

    # Try COQL first, fall back to search on any failure
    deals = None
    try:
        deals = _fetch_coql(year, month)
    except Exception as e:
        logger.warning(f"COQL failed ({e}), falling back to search")
        deals = None

    if deals is None:
        deals = _fetch_search_by_date(year, month)

    # Dedup
    seen = set()
    unique = []
    for d in deals:
        did = d.get("id")
        if did and did not in seen:
            seen.add(did)
            unique.append(d)

    _deal_cache["data"] = unique
    _deal_cache["timestamp"] = now
    _deal_cache["key"] = key
    return unique


# ── Transform helpers ──────────────────────────────────────────────

def _extract_name(field_val):
    if isinstance(field_val, dict):
        return field_val.get("name", "")
    return str(field_val or "")


def _parse_dt(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(s[:19])
    except ValueError:
        return None


def _days_since(dt_str):
    dt = _parse_dt(dt_str)
    if not dt:
        return 0
    now = datetime.utcnow() - timedelta(hours=3)  # BRT
    return max(round((now - dt).total_seconds() / 86400, 1), 0)


def normalize_deal(d):
    """Normalize a raw Zoho deal into a flat dict."""
    return {
        "id": d.get("id", ""),
        "deal_name": d.get("Deal_Name", ""),
        "stage": d.get("Stage", ""),
        "created_time": d.get("Created_Time", ""),
        "modified_time": d.get("Modified_Time", ""),
        "amount": float(d.get("Amount") or 0),
        "sdr": _extract_name(d.get("Executiva_de_Pre_Vendas")),
        "closer": _extract_name(d.get("Executiva_de_Vendas") or d.get("Owner")),
        "owner": _extract_name(d.get("Owner")),
        "score_lead_mkt": d.get("Pontua_o_do_Lead") or None,
        "hora_reuniao": d.get("Hora_da_Reuni_o") or None,
        "days_in_stage": _days_since(d.get("Modified_Time")),
        "days_since_created": _days_since(d.get("Created_Time")),
    }
