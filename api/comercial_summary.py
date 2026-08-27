"""API endpoint — lightweight comercial summary for the Hub dashboard."""

import json
import os
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from collections import Counter

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

# ── Config ──────────────────────────────────────────────────────────────────

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEET_LEADS = "Leads"
SHEET_APPOINTMENTS = "Agendamentos"
SHEET_SALES = "Vendas"

COL_LEAD_DATE = "Data"
COL_LEAD_SCORE = "Score Lead"
COL_APPT_DATE = "Data do agendamento"
COL_APPT_SDR = "SDR"
COL_SALE_DATE = "Data de Fechamento"
COL_SALE_AMOUNT = "Montante"
COL_SALE_CASH = "Receita"
COL_SALE_CLOSER = "Closer"
COL_SALE_SDR = "SDR"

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


def _parse_date(df, col):
    if not df.empty and col in df.columns:
        df[col] = pd.to_datetime(df[col], dayfirst=True, errors="coerce")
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

    leads = _parse_date(to_df(SHEET_LEADS), COL_LEAD_DATE)
    appts = _parse_date(to_df(SHEET_APPOINTMENTS), COL_APPT_DATE)
    sales = _parse_date(to_df(SHEET_SALES), COL_SALE_DATE)

    if COL_SALE_AMOUNT in sales.columns:
        sales["amount"] = sales[COL_SALE_AMOUNT].apply(_parse_currency)
    else:
        sales["amount"] = 0.0
    if COL_SALE_CASH in sales.columns:
        sales["cash"] = sales[COL_SALE_CASH].apply(_parse_currency)
    else:
        sales["cash"] = 0.0

    today = _today_brt()
    y, m = today.year, today.month

    p_leads = _filter_month(leads, COL_LEAD_DATE, y, m)
    p_appts = _filter_month(appts, COL_APPT_DATE, y, m)
    p_sales = _filter_month(sales, COL_SALE_DATE, y, m)

    total_leads = len(p_leads)
    total_mql = 0
    if not p_leads.empty and COL_LEAD_SCORE in p_leads.columns:
        total_mql = int(p_leads[COL_LEAD_SCORE].isin(MQL_SCORES).sum())

    total_agendamentos = len(p_appts)
    volume_vendas = len(p_sales)
    faturamento = round(p_sales["amount"].sum(), 2) if not p_sales.empty else 0.0
    cash_collected = round(p_sales["cash"].sum(), 2) if not p_sales.empty else 0.0
    conversion_rate = round(volume_vendas / total_leads * 100, 2) if total_leads > 0 else 0.0

    # Top closer
    top_closer = None
    if not p_sales.empty and COL_SALE_CLOSER in p_sales.columns:
        closer_counts = p_sales[COL_SALE_CLOSER].value_counts()
        if not closer_counts.empty:
            top_closer = closer_counts.index[0]

    # Top SDR
    top_sdr = None
    if not p_appts.empty and COL_APPT_SDR in p_appts.columns:
        sdr_counts = p_appts[COL_APPT_SDR].value_counts()
        if not sdr_counts.empty:
            top_sdr = sdr_counts.index[0]

    # Sparklines — daily counts for last 30 days
    spark_start = today - timedelta(days=29)
    date_range = pd.date_range(spark_start, today)

    def daily_counts(df, col):
        if df.empty or col not in df.columns:
            return [0] * len(date_range)
        counts = df.groupby(df[col].dt.date).size()
        return [int(counts.get(d.date(), 0)) for d in date_range]

    def daily_sums(df, col, val_col):
        if df.empty or col not in df.columns:
            return [0.0] * len(date_range)
        sums = df.groupby(df[col].dt.date)[val_col].sum()
        return [round(float(sums.get(d.date(), 0)), 2) for d in date_range]

    sparklines = {
        "faturamento": daily_sums(sales, COL_SALE_DATE, "amount"),
        "leads": daily_counts(leads, COL_LEAD_DATE),
        "vendas": daily_counts(sales, COL_SALE_DATE),
    }

    result = {
        "faturamento": faturamento,
        "cash_collected": cash_collected,
        "volume_vendas": volume_vendas,
        "total_leads": total_leads,
        "total_mql": total_mql,
        "total_agendamentos": total_agendamentos,
        "conversion_rate": conversion_rate,
        "top_closer": top_closer,
        "top_sdr": top_sdr,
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
