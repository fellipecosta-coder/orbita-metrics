"""Reunioes — agendamentos + comparecimentos via Cal.com + Sheets.

Fontes:
1. Cal.com API: bookings com status, no-show, closer, SDR
2. Google Sheets: aba Agendamentos (volume por closer)

Retorna: agendamentos por closer, taxa de comparecimento, no-show, conversao.
"""

import json
import os
import logging
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse, parse_qs

import requests
import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

# Resolução canônica de closer/sdr — MESMA do hub (VIEW `hub`, migration 018) e
# dos syncs (_sync_common). Substitui o CLOSER_ALIASES local (6 entradas) por
# usar a fonte única bundlada em api/services/. Ver parity test em
# scripts/jobs/test_canonical_pessoa_parity.py.
try:
    from api.services.canonical_pessoa import canonical_closer, canonical_sdr
except ImportError:  # fallback p/ runtime onde 'api' não é pacote (CWD = api/)
    import os as _os
    import sys as _sys
    _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
    from services.canonical_pessoa import canonical_closer, canonical_sdr

logger = logging.getLogger(__name__)

CAL_API_KEY = os.environ.get("CAL_API_KEY", "")
CAL_BASE = "https://api.cal.com/v2"
BRT = timezone(timedelta(hours=-3))

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SCOPES = ["https://spreadsheets.google.com/feeds", "https://www.googleapis.com/auth/drive"]

# Mapear email do Cal.com para nome canonico
CLOSER_EMAIL_MAP = {
    "helenabracco@orbitaedu.com.br": "Helena Bracco",
    "julia_rocha@parceiroestrategia.com.br": "Julia Rocha",
    "marinarocha@orbitaedu.com.br": "Marina Rocha",
    "joao.nunes@orbitaedu.com.br": "João Pedro Nunes",
}

_cache = {"data": None, "timestamp": 0, "ttl": 300}


def _fetch_cal_bookings(year, month):
    """Busca todos os bookings do Cal.com para o mes."""
    if not CAL_API_KEY:
        return []

    headers = {"Authorization": f"Bearer {CAL_API_KEY}"}
    all_bookings = []
    cursor = None

    # Periodo
    start = f"{year}-{month:02d}-01T00:00:00.000Z"
    if month == 12:
        end = f"{year + 1}-01-01T00:00:00.000Z"
    else:
        end = f"{year}-{month + 1:02d}-01T00:00:00.000Z"

    for _ in range(20):  # max 20 paginas
        params = {"limit": 100, "afterStart": start, "beforeEnd": end}
        if cursor:
            params["cursor"] = cursor

        try:
            resp = requests.get(f"{CAL_BASE}/bookings", headers=headers, params=params, timeout=15)
            if resp.status_code != 200:
                break
            data = resp.json().get("data", {})
            bookings = data.get("bookings", [])
            if not bookings:
                break
            all_bookings.extend(bookings)
            if not data.get("hasMore"):
                break
            cursor = data.get("nextCursor")
            _time.sleep(0.1)
        except Exception as e:
            logger.warning(f"Cal.com fetch error: {e}")
            break

    return all_bookings


def _fetch_sheets_agendamentos(year, month):
    """Busca agendamentos da aba Sheets."""
    raw = os.environ.get("GOOGLE_CREDENTIALS", "")
    if not raw:
        return pd.DataFrame()
    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(raw), SCOPES)
    client = gspread.authorize(creds)
    ss = client.open(SPREADSHEET_NAME)
    try:
        vals = ss.worksheet("Agendamentos").get_all_values()
    except Exception:
        return pd.DataFrame()
    if not vals:
        return pd.DataFrame()
    df = pd.DataFrame(vals[1:], columns=vals[0])
    df["_date"] = pd.to_datetime(df.get("Data do agendamento", ""), dayfirst=True, errors="coerce")
    return df[(df["_date"].dt.month == month) & (df["_date"].dt.year == year)]


def _process(year, month):
    now = _time.time()
    cache_key = f"reunioes-{year}-{month}"
    if _cache.get("key") == cache_key and _cache["data"] and (now - _cache["timestamp"]) < _cache["ttl"]:
        return _cache["data"]

    # Cal.com bookings
    bookings = _fetch_cal_bookings(year, month)

    # Sheets agendamentos
    sheets_agend = _fetch_sheets_agendamentos(year, month)

    # Processar Cal.com
    by_closer = {}
    simple_bookings = []  # forma enxuta p/ cruzamento com Zoho (reunioes_cross)
    total_bookings = 0
    total_accepted = 0
    total_cancelled = 0
    total_noshow = 0
    total_showed = 0
    today = datetime.now(BRT)

    for b in bookings:
        status = b.get("status", "")
        if status == "CANCELLED":
            total_cancelled += 1
            continue

        total_bookings += 1
        user = b.get("user", {})
        email = user.get("email", "")
        closer = CLOSER_EMAIL_MAP.get(email, user.get("name", "Desconhecido"))
        closer = canonical_closer(closer)  # canônico (bate com o ranking do hub)

        # Parse start time
        start_str = b.get("startTime", "")
        try:
            start_dt = datetime.fromisoformat(start_str.replace("Z", "+00:00")).astimezone(BRT)
        except Exception:
            start_dt = None

        # Verificar se ja aconteceu
        past = start_dt and start_dt < today
        is_noshow = False
        if past:
            attendees = b.get("attendees", [])
            is_noshow = any(a.get("noShow", False) for a in attendees)
            if is_noshow:
                total_noshow += 1
            else:
                total_showed += 1
            total_accepted += 1

        # SDR
        responses = b.get("responses", {})
        _sdr_raw = responses.get("Executiva-de-Pr--vendas", "")
        sdr = canonical_sdr(_sdr_raw) if str(_sdr_raw).strip() else ""
        lead_name = responses.get("name", "") or (b.get("attendees", [{}])[0].get("name", "") if b.get("attendees") else "")

        if closer not in by_closer:
            by_closer[closer] = {
                "agendados": 0, "realizados": 0, "no_show": 0,
                "cancelados": 0, "pendentes": 0, "leads": [],
            }

        by_closer[closer]["agendados"] += 1
        if past:
            if is_noshow:
                by_closer[closer]["no_show"] += 1
            else:
                by_closer[closer]["realizados"] += 1
        else:
            by_closer[closer]["pendentes"] += 1

        booking_status = "no_show" if is_noshow else "realizada" if past else "pendente"
        by_closer[closer]["leads"].append({
            "name": lead_name,
            "date": start_dt.strftime("%d/%m %H:%M") if start_dt else "",
            "status": booking_status,
            "sdr": sdr,
        })
        simple_bookings.append({
            "name": lead_name,
            "closer": closer,
            "sdr": sdr,
            "start": start_dt.isoformat() if start_dt else "",
            "status": booking_status,
        })

    # Conversao: cruzar com vendas (sheets)
    closer_list = []
    for closer, info in sorted(by_closer.items(), key=lambda x: -x[1]["agendados"]):
        taxa_show = round(info["realizados"] / (info["realizados"] + info["no_show"]) * 100, 1) if (info["realizados"] + info["no_show"]) > 0 else 0
        closer_list.append({
            "name": closer,
            "agendados": info["agendados"],
            "realizados": info["realizados"],
            "no_show": info["no_show"],
            "pendentes": info["pendentes"],
            "taxa_show": taxa_show,
            "leads": info["leads"][:20],  # max 20 leads por closer
        })

    # Sheets data — closer canônico (mesma resolução do hub; nulo/vazio → 'Não atribuído')
    if not sheets_agend.empty and "Closer" in sheets_agend.columns:
        sheets_agend["Closer"] = sheets_agend["Closer"].astype(str).map(canonical_closer)
    sheets_total = len(sheets_agend) if not sheets_agend.empty else 0
    sheets_by_closer = {}
    if not sheets_agend.empty and "Closer" in sheets_agend.columns:
        for cl, group in sheets_agend.groupby("Closer"):
            if cl and cl.strip():
                sheets_by_closer[cl.strip()] = len(group)

    taxa_show_geral = round(total_showed / (total_showed + total_noshow) * 100, 1) if (total_showed + total_noshow) > 0 else 0

    result = {
        "available": True,
        "source": "cal.com" if bookings else "sheets",
        "cal_available": bool(bookings),
        "period": f"{year}-{month:02d}",
        "totals": {
            "bookings": total_bookings,
            "realizados": total_showed,
            "no_show": total_noshow,
            "cancelados": total_cancelled,
            "pendentes": total_bookings - total_accepted,
            "taxa_show": taxa_show_geral,
        },
        "by_closer": closer_list,
        "sheets": {
            "total": sheets_total,
            "by_closer": sheets_by_closer,
        },
        "last_updated": datetime.now(BRT).strftime("%d/%m/%Y %H:%M"),
    }

    # Cruzamento com cards do Zoho (aditivo, fail-safe — se o Zoho cair/timeout,
    # a aba segue funcionando só com cal.com e cross = None).
    try:
        from api.services.zoho_pipeline_service import fetch_pipeline_month, normalize_deal
        from api.services.reunioes_cross import build_cross
        deals = [normalize_deal(d) for d in fetch_pipeline_month(year, month)]
        result["cross"] = build_cross(
            simple_bookings, deals, today=datetime.now(BRT).replace(tzinfo=None)
        )
    except Exception:
        logger.exception("reunioes cross (zoho) falhou — seguindo sem cruzamento")
        result["cross"] = None

    _cache["data"] = result
    _cache["timestamp"] = now
    _cache["key"] = cache_key
    return result


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            now_brt = datetime.now(BRT)
            year = int(qs.get("year", [now_brt.year])[0])
            month = int(qs.get("month", [now_brt.month])[0])

            data = _process(year, month)

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("reunioes_data error")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Erro ao processar dados de reunioes"}).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
