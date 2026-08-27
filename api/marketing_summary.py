"""API endpoint — marketing summary for the Hub dashboard."""

import json
import os
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

# ── Config ──────────────────────────────────────────────────────────────────

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEET_ADS = "Tráfego"
SHEET_LEADS = "Leads"

COL_ADS_DATE = "Date"
COL_ADS_SPEND = "Spend (Cost, Amount Spent)"
COL_ADS_LEADS = "Action FB Pixel Lead (Offsite Conversion)"
COL_ADS_CPL = "Cost Per Action Leads"

COL_LEAD_DATE = "Data"
COL_LEAD_SCORE = "Score Lead"

MQL_SCORES = ("Qualificado", "Muito Qualificado")

SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]

# ── Cache ───────────────────────────────────────────────────────────────────

_CACHE_TTL = 300
_cache = {"data": None, "timestamp": 0}

# ── Helpers ─────────────────────────────────────────────────────────────────


def _today_brt():
    return (datetime.utcnow() - timedelta(hours=3)).date()


def _parse_currency(s):
    if pd.isna(s) or s == "":
        return 0.0
    s = str(s).replace("R$", "").replace(".", "").replace(",", ".").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def _parse_numeric(s):
    if pd.isna(s) or s == "":
        return 0.0
    s = str(s).replace(".", "").replace(",", ".").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def _parse_date(df, col):
    if not df.empty and col in df.columns:
        df[col] = pd.to_datetime(
            df[col].astype(str).str.replace("-", "/"),
            dayfirst=True,
            errors="coerce",
        )
    return df


def _filter_month(df, col, year, month):
    if df.empty or col not in df.columns:
        return pd.DataFrame()
    mask = (df[col].dt.year == year) & (df[col].dt.month == month)
    return df[mask]


# ── Core ────────────────────────────────────────────────────────────────────


def _compute():
    raw = os.environ.get("GOOGLE_CREDENTIALS")
    if not raw:
        raise RuntimeError("GOOGLE_CREDENTIALS not set")

    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]

    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(raw), SCOPES)
    client = gspread.authorize(creds)
    ss = client.open(SPREADSHEET_NAME)

    def to_df(name):
        try:
            vals = ss.worksheet(name).get_all_values()
        except gspread.exceptions.WorksheetNotFound:
            return pd.DataFrame()
        if not vals:
            return pd.DataFrame()
        return pd.DataFrame(vals[1:], columns=vals[0])

    ads = _parse_date(to_df(SHEET_ADS), COL_ADS_DATE)
    leads = _parse_date(to_df(SHEET_LEADS), COL_LEAD_DATE)

    # Parse spend and ad leads
    if not ads.empty and COL_ADS_SPEND in ads.columns:
        ads["spend"] = ads[COL_ADS_SPEND].apply(_parse_currency)
    else:
        if not ads.empty:
            ads["spend"] = 0.0

    if not ads.empty and COL_ADS_LEADS in ads.columns:
        ads["ad_leads"] = ads[COL_ADS_LEADS].apply(_parse_numeric)
    else:
        if not ads.empty:
            ads["ad_leads"] = 0.0

    today = _today_brt()
    y, m = today.year, today.month

    p_ads = _filter_month(ads, COL_ADS_DATE, y, m)
    p_leads = _filter_month(leads, COL_LEAD_DATE, y, m)

    total_investido = round(p_ads["spend"].sum(), 2) if not p_ads.empty else 0.0
    leads_ads = int(p_ads["ad_leads"].sum()) if not p_ads.empty else 0
    cpl_medio = round(total_investido / leads_ads, 2) if leads_ads > 0 else 0.0

    total_leads = len(p_leads)
    leads_organico = max(total_leads - leads_ads, 0)

    total_mql = 0
    if not p_leads.empty and COL_LEAD_SCORE in p_leads.columns:
        total_mql = int(p_leads[COL_LEAD_SCORE].isin(MQL_SCORES).sum())

    mql_rate = round(total_mql / total_leads * 100, 2) if total_leads > 0 else 0.0

    # Sparklines — daily for last 30 days
    spark_start = today - timedelta(days=29)
    date_range = pd.date_range(spark_start, today)

    def daily_sums(df, col, val_col):
        if df.empty or col not in df.columns:
            return [0.0] * len(date_range)
        sums = df.groupby(df[col].dt.date)[val_col].sum()
        return [round(float(sums.get(d.date(), 0)), 2) for d in date_range]

    def daily_counts(df, col):
        if df.empty or col not in df.columns:
            return [0] * len(date_range)
        counts = df.groupby(df[col].dt.date).size()
        return [int(counts.get(d.date(), 0)) for d in date_range]

    sparklines = {
        "investimento": daily_sums(ads, COL_ADS_DATE, "spend"),
        "leads": daily_counts(leads, COL_LEAD_DATE),
    }

    result = {
        "total_investido": total_investido,
        "leads_ads": leads_ads,
        "cpl_medio": cpl_medio,
        "leads_organico": leads_organico,
        "total_leads": total_leads,
        "total_mql": total_mql,
        "mql_rate": mql_rate,
        "sparklines": sparklines,
        "period": f"{y}-{m:02d}",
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
