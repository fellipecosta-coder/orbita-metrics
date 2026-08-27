"""API endpoint — individual performance data for a specific SDR or Closer."""

import json
import os
import logging
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

# Resolução canônica de closer/sdr — MESMA do hub (migration 018) e dos syncs
# (_sync_common). Substitui o SDR_ALIASES local (4 entradas, com typo
# "VItória"). Ver scripts/jobs/test_canonical_pessoa_parity.py.
try:
    from api.services.canonical_pessoa import canonical_closer, canonical_sdr
except ImportError:  # fallback p/ runtime onde 'api' não é pacote (CWD = api/)
    import os as _os
    import sys as _sys
    _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
    from services.canonical_pessoa import canonical_closer, canonical_sdr

logger = logging.getLogger(__name__)

# ── Config (same as dashboard_data) ─────────────────────────────────────

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEET_LEADS = "Leads"
SHEET_APPOINTMENTS = "Agendamentos"
SHEET_SALES = "Vendas"

COL_LEAD_DATE = "Data"
COL_LEAD_NAME = "Nome"
COL_LEAD_SDR = "SDR"
COL_LEAD_SCORE = "Score Lead"
MQL_SCORES = ("Qualificado", "Muito Qualificado")

COL_APPT_DATE = "Data do agendamento"
COL_APPT_SDR = "SDR"
COL_APPT_LEAD = "Nome do Lead"
COL_APPT_CLOSER = "Closer"

COL_SALE_DATE = "Data de Fechamento"
COL_SALE_AMOUNT = "Montante"
COL_SALE_CASH = "Receita"
COL_SALE_CLOSER = "Closer"
COL_SALE_LEAD = "Nome do Lead"
COL_SALE_PRODUCT = "Produto"
COL_SALE_SDR = "SDR"

# Junho 2026. SDR não tem meta de fechamento (só closer).
METAS_SDR = {
    "Ana Carolina":      {"agendamentos": 90,  "faturamento": 1100000},
    "Vitória Camargo":    {"agendamentos": 112, "faturamento": 770000},
    "Bianca Teixeira": {"agendamentos": 55,  "faturamento": 260000},
    "Fernanda Teixeira":    {"agendamentos": 42,  "faturamento": 150000},
}

METAS_CLOSER = {
    "Helena Bracco":        {"faturamento": 930000, "fechamentos": 35},
    "Marina Rocha":      {"faturamento": 829000, "fechamentos": 28},
    "Julia Rocha":     {"faturamento": 746000, "fechamentos": 29},
    "João Pedro Nunes":  {"faturamento": 591000, "fechamentos": 19},
}

SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]


import time as _time

_CACHE_TTL = 300
_cache = {"data": None, "timestamp": 0}


def _fetch_sheets_raw():
    raw = os.environ.get("GOOGLE_CREDENTIALS")
    if not raw:
        raise RuntimeError("GOOGLE_CREDENTIALS not set")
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

    return to_df(SHEET_LEADS), to_df(SHEET_APPOINTMENTS), to_df(SHEET_SALES)


def _fetch_sheets():
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]
    data = _fetch_sheets_raw()
    _cache["data"] = data
    _cache["timestamp"] = now
    return data


def _parse_date(df, col):
    if not df.empty and col in df.columns:
        df[col] = pd.to_datetime(df[col], dayfirst=True, errors="coerce")
    return df


def _parse_currency(s):
    if pd.isna(s) or s == "":
        return 0.0
    s = str(s).replace("R$", "").replace(".", "").replace(",", ".").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def _canon_col(df, col, fn):
    """Aplica resolução canônica (fn) a uma coluna de pessoa, se existir.
    Mesma resolução do hub → rankings/perfis batem com o dashboard canônico."""
    if not df.empty and col in df.columns:
        df[col] = df[col].astype(str).map(fn)
    return df


def _prepare(leads, appts, sales):
    leads = _parse_date(leads, COL_LEAD_DATE)
    leads = _canon_col(leads, COL_LEAD_SDR, canonical_sdr)
    if COL_LEAD_SCORE in leads.columns:
        leads["is_mql"] = leads[COL_LEAD_SCORE].isin(MQL_SCORES)

    appts = _parse_date(appts, COL_APPT_DATE)
    appts = _canon_col(appts, COL_APPT_SDR, canonical_sdr)
    appts = _canon_col(appts, COL_APPT_CLOSER, canonical_closer)

    sales = _parse_date(sales, COL_SALE_DATE)
    sales = _canon_col(sales, COL_SALE_CLOSER, canonical_closer)
    sales = _canon_col(sales, COL_SALE_SDR, canonical_sdr)
    if COL_SALE_AMOUNT in sales.columns:
        sales["amount"] = sales[COL_SALE_AMOUNT].apply(_parse_currency)
    else:
        sales["amount"] = 0.0
    if COL_SALE_CASH in sales.columns:
        sales["cash"] = sales[COL_SALE_CASH].apply(_parse_currency)
    else:
        sales["cash"] = 0.0

    return leads, appts, sales


def _filter(df, col, start, end):
    if df.empty or col not in df.columns:
        return pd.DataFrame()
    mask = (df[col].dt.date >= start) & (df[col].dt.date <= end)
    return df[mask]


def _get_month_range(year, month):
    today = datetime.now().date()
    start = datetime(year, month, 1).date()
    if month == 12:
        end = datetime(year + 1, 1, 1).date() - timedelta(days=1)
    else:
        end = datetime(year, month + 1, 1).date() - timedelta(days=1)
    if end > today:
        end = today
    return start, end


def _daily_trend_person(df, date_col, start, end):
    days = []
    cur = start
    while cur <= end:
        count = int((df[date_col].dt.date == cur).sum()) if not df.empty else 0
        days.append({"date": cur.strftime("%d/%m"), "value": count})
        cur += timedelta(days=1)
    return days


def _weekly_agg(daily):
    """Group daily values into weeks."""
    weeks = []
    for i in range(0, len(daily), 7):
        chunk = daily[i:i+7]
        total = sum(d["value"] for d in chunk)
        label = f"{chunk[0]['date']}"
        weeks.append({"week": label, "value": total})
    return weeks


def _compute_sdr_profile(name, leads, appts, sales, start, end):
    """Full individual analysis for an SDR."""
    # Filter data for this person
    my_leads = leads[leads[COL_LEAD_SDR] == name] if not leads.empty and COL_LEAD_SDR in leads.columns else pd.DataFrame()
    my_appts = appts[appts[COL_APPT_SDR] == name] if not appts.empty and COL_APPT_SDR in appts.columns else pd.DataFrame()

    # Revenue via lead cross-reference
    lead_map = {}
    if not my_leads.empty and COL_LEAD_NAME in my_leads.columns:
        for _, r in my_leads.iterrows():
            key = str(r.get(COL_LEAD_NAME, "")).lower().strip()
            if key:
                lead_map[key] = True

    my_revenue = 0.0
    my_cash = 0.0
    my_sales_count = 0
    my_products = {}
    if not sales.empty:
        for _, r in sales.iterrows():
            key = str(r.get(COL_SALE_LEAD, "")).lower().strip()
            if lead_map.get(key):
                amt = r.get("amount", 0)
                cash = r.get("cash", 0)
                my_revenue += amt
                my_cash += cash
                my_sales_count += 1
                prod = str(r.get(COL_SALE_PRODUCT, "Outros"))
                my_products[prod] = my_products.get(prod, 0) + 1

    n_leads = len(my_leads)
    n_mql = int(my_leads["is_mql"].sum()) if not my_leads.empty and "is_mql" in my_leads.columns else 0
    n_appts = len(my_appts)

    # Meta
    meta = METAS_SDR.get(name, {})
    meta_agend = meta.get("agendamentos", 0)
    meta_fech = meta.get("fechamentos", 0)
    meta_fat = meta.get("faturamento", 0)

    # Daily trends
    daily_leads = _daily_trend_person(my_leads, COL_LEAD_DATE, start, end)
    daily_appts = _daily_trend_person(my_appts, COL_APPT_DATE, start, end)

    # Weekly aggregation
    weekly_leads = _weekly_agg(daily_leads)
    weekly_appts = _weekly_agg(daily_appts)

    # Lead scoring distribution
    scoring = []
    if not my_leads.empty and COL_LEAD_SCORE in my_leads.columns:
        counts = my_leads[COL_LEAD_SCORE].value_counts().to_dict()
        scoring = [{"label": k, "value": v} for k, v in counts.items() if k]

    # Business days calculation
    today = datetime.now().date()
    total_bdays = 0
    elapsed_bdays = 0
    cur = start
    while cur <= end:
        if cur.weekday() < 5:
            total_bdays += 1
            if cur <= today:
                elapsed_bdays += 1
        cur += timedelta(days=1)

    # Averages per business day
    avg_leads_day = round(n_leads / elapsed_bdays, 1) if elapsed_bdays > 0 else 0
    avg_appts_day = round(n_appts / elapsed_bdays, 1) if elapsed_bdays > 0 else 0

    return {
        "role": "sdr",
        "name": name,
        "kpis": {
            "leads": n_leads,
            "mql": n_mql,
            "mql_rate": round(n_mql / n_leads * 100, 1) if n_leads > 0 else 0,
            "agendamentos": n_appts,
            "taxa_conversao": round(n_appts / n_leads * 100, 1) if n_leads > 0 else 0,
            "vendas": my_sales_count,
            "faturamento": round(my_revenue, 2),
            "cash_collected": round(my_cash, 2),
            "ticket_medio": round(my_revenue / my_sales_count, 2) if my_sales_count > 0 else 0,
            "avg_leads_dia": avg_leads_day,
            "avg_agend_dia": avg_appts_day,
        },
        "metas": {
            "agendamentos": meta_agend,
            "fechamentos": meta_fech,
            "faturamento": meta_fat,
            "pct_agendamentos": round(n_appts / meta_agend * 100, 1) if meta_agend > 0 else 0,
            "pct_fechamentos": round(my_sales_count / meta_fech * 100, 1) if meta_fech > 0 else 0,
            "pct_faturamento": round(my_revenue / meta_fat * 100, 1) if meta_fat > 0 else 0,
        },
        "daily_leads": daily_leads,
        "daily_appts": daily_appts,
        "weekly_leads": weekly_leads,
        "weekly_appts": weekly_appts,
        "lead_scoring": scoring,
        "product_mix": [{"produto": k, "vendas": v} for k, v in sorted(my_products.items(), key=lambda x: x[1], reverse=True)],
        "dias_uteis": {"total": total_bdays, "elapsed": elapsed_bdays, "restantes": total_bdays - elapsed_bdays},
    }


def _compute_closer_profile(name, leads, appts, sales, start, end):
    """Full individual analysis for a Closer."""
    my_appts = appts[appts[COL_APPT_CLOSER] == name] if not appts.empty and COL_APPT_CLOSER in appts.columns else pd.DataFrame()
    my_sales = sales[sales[COL_SALE_CLOSER] == name] if not sales.empty and COL_SALE_CLOSER in sales.columns else pd.DataFrame()

    n_appts = len(my_appts)
    n_vendas = len(my_sales)
    faturamento = my_sales["amount"].sum() if not my_sales.empty else 0.0
    cash = my_sales["cash"].sum() if not my_sales.empty else 0.0
    conversao = round(n_vendas / n_appts * 100, 1) if n_appts > 0 else 0.0

    # Product mix
    products = {}
    if not my_sales.empty and COL_SALE_PRODUCT in my_sales.columns:
        for _, r in my_sales.iterrows():
            prod = str(r.get(COL_SALE_PRODUCT, "Outros"))
            if prod.strip():
                products[prod] = products.get(prod, 0) + 1

    # Daily trend - sales
    daily_vendas = []
    daily_fat = []
    cur = start
    while cur <= end:
        if not my_sales.empty:
            day_sales = my_sales[my_sales[COL_SALE_DATE].dt.date == cur]
            daily_vendas.append({"date": cur.strftime("%d/%m"), "value": len(day_sales)})
            daily_fat.append({"date": cur.strftime("%d/%m"), "value": round(float(day_sales["amount"].sum()), 2)})
        else:
            daily_vendas.append({"date": cur.strftime("%d/%m"), "value": 0})
            daily_fat.append({"date": cur.strftime("%d/%m"), "value": 0})
        cur += timedelta(days=1)

    # Meta
    meta = METAS_CLOSER.get(name, {})
    meta_fech = meta.get("fechamentos", 0)
    meta_fat = meta.get("faturamento", 0)

    # Business days
    today = datetime.now().date()
    total_bdays = 0
    elapsed_bdays = 0
    cur = start
    while cur <= end:
        if cur.weekday() < 5:
            total_bdays += 1
            if cur <= today:
                elapsed_bdays += 1
        cur += timedelta(days=1)

    # Top deals
    top_deals = []
    if not my_sales.empty:
        sorted_sales = my_sales.sort_values("amount", ascending=False).head(5)
        for _, r in sorted_sales.iterrows():
            top_deals.append({
                "lead": str(r.get(COL_SALE_LEAD, "")),
                "valor": round(r.get("amount", 0), 2),
                "produto": str(r.get(COL_SALE_PRODUCT, "")),
                "data": r[COL_SALE_DATE].strftime("%d/%m") if pd.notna(r[COL_SALE_DATE]) else "",
            })

    return {
        "role": "closer",
        "name": name,
        "kpis": {
            "agendamentos_recebidos": n_appts,
            "vendas": n_vendas,
            "conversao": conversao,
            "faturamento": round(faturamento, 2),
            "cash_collected": round(cash, 2),
            "pct_recebido": round(cash / faturamento * 100, 1) if faturamento > 0 else 0,
            "ticket_medio": round(faturamento / n_vendas, 2) if n_vendas > 0 else 0,
            "avg_vendas_dia": round(n_vendas / elapsed_bdays, 1) if elapsed_bdays > 0 else 0,
        },
        "metas": {
            "fechamentos": meta_fech,
            "faturamento": meta_fat,
            "pct_fechamentos": round(n_vendas / meta_fech * 100, 1) if meta_fech > 0 else 0,
            "pct_faturamento": round(faturamento / meta_fat * 100, 1) if meta_fat > 0 else 0,
        },
        "daily_vendas": daily_vendas,
        "daily_faturamento": daily_fat,
        "weekly_vendas": _weekly_agg(daily_vendas),
        "product_mix": [{"produto": k, "vendas": v} for k, v in sorted(products.items(), key=lambda x: x[1], reverse=True)],
        "top_deals": top_deals,
        "dias_uteis": {"total": total_bdays, "elapsed": elapsed_bdays, "restantes": total_bdays - elapsed_bdays},
    }


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            name = qs.get("name", [None])[0]
            role = qs.get("role", ["sdr"])[0]
            year = int(qs.get("year", [datetime.now().year])[0])
            month = int(qs.get("month", [datetime.now().month])[0])

            if not name:
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "name parameter required"}).encode())
                return

            # Canonicaliza o nome pedido p/ casar com as colunas já canonicalizadas
            # e com as chaves de METAS_* (ex.: "Júlia Rocha" → "Julia Rocha").
            name = canonical_closer(name) if role == "closer" else canonical_sdr(name)

            leads, appts, sales = _fetch_sheets()
            leads, appts, sales = _prepare(leads, appts, sales)

            start, end = _get_month_range(year, month)
            p_leads = _filter(leads, COL_LEAD_DATE, start, end)
            p_appts = _filter(appts, COL_APPT_DATE, start, end)
            p_sales = _filter(sales, COL_SALE_DATE, start, end)

            if role == "closer":
                data = _compute_closer_profile(name, p_leads, p_appts, p_sales, start, end)
            else:
                data = _compute_sdr_profile(name, p_leads, p_appts, p_sales, start, end)

            data["period_label"] = f"{start.strftime('%d/%m/%Y')} — {end.strftime('%d/%m/%Y')}"

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("individual_data error")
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
