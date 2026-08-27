"""API endpoint — Funnel profile analysis.

Compares client profiles across 4 funnel stages:
Desqualificados, Leads, Agendamentos, Vendas.

Three analysis axes:
1. Score distribution vs conversion rate per stage
2. Product distribution by SDR
3. Profile comparison: disqualified vs closed
"""

import json
import os
import logging
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

try:
    from shared_constants import (
        MQL_SCORES, SDR_ALIASES, CLOSER_ALIASES, PRODUCT_ALIASES,
        normalize_sdr, normalize_closer, normalize_name, parse_currency,
        _strip_accents, _SDR_STRIPPED, _CLOSER_STRIPPED,
        COL_LEAD_DATE, COL_LEAD_SDR, COL_LEAD_SCORE,
        COL_APPT_DATE, COL_APPT_SDR, COL_APPT_CLOSER,
        COL_SALE_DATE, COL_SALE_CLOSER, COL_SALE_SDR, COL_SALE_AMOUNT, COL_SALE_CASH,
    )
except ImportError:
    from api.shared_constants import (
        MQL_SCORES, SDR_ALIASES, CLOSER_ALIASES, PRODUCT_ALIASES,
        normalize_sdr, normalize_closer, normalize_name, parse_currency,
        _strip_accents, _SDR_STRIPPED, _CLOSER_STRIPPED,
        COL_LEAD_DATE, COL_LEAD_SDR, COL_LEAD_SCORE,
        COL_APPT_DATE, COL_APPT_SDR, COL_APPT_CLOSER,
        COL_SALE_DATE, COL_SALE_CLOSER, COL_SALE_SDR, COL_SALE_AMOUNT, COL_SALE_CASH,
    )

logger = logging.getLogger(__name__)

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEET_LEADS = "Leads"
SHEET_APPOINTMENTS = "Agendamentos"
SHEET_SALES = "Vendas"
SHEET_DISQUALIFIED = "Desqualificados"

COL_SALE_PRODUCT = "Produto"
COL_SALE_PAYMENT = "Método de Pagamento"
COL_APPT_LEAD = "Nome do Lead"
COL_SALE_LEAD = "Nome do Lead"
COL_LEAD_NAME = "Nome"
COL_DQ_DATE = "Data"
COL_DQ_SDR = "SDR"
COL_DQ_SCORE = "Score Lead"
COL_DQ_REASON = "Motivo"

SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]

_CACHE_TTL = 300
_cache = {"data": None, "timestamp": 0}


def _fetch_sheets():
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]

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

    data = (to_df(SHEET_LEADS), to_df(SHEET_APPOINTMENTS),
            to_df(SHEET_SALES), to_df(SHEET_DISQUALIFIED))
    _cache["data"] = data
    _cache["timestamp"] = now
    return data


def _normalize_product(df, col):
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    lowered = original.str.lower()
    df[col] = lowered.map(PRODUCT_ALIASES).fillna(original)
    return df


def _today_brt():
    return (datetime.utcnow() - timedelta(hours=3)).date()


def _get_date_range(period, year, month):
    today = _today_brt()
    y = int(year) if year else today.year

    if period == "month":
        m = int(month) if month else today.month
        start = datetime(y, m, 1).date()
        if m == 12:
            end = datetime(y + 1, 1, 1).date() - timedelta(days=1)
        else:
            end = datetime(y, m + 1, 1).date() - timedelta(days=1)
        if end > today:
            end = today
        return start, end

    if period == "ytd":
        return datetime(y, 1, 1).date(), today

    # default: full month
    m = int(month) if month else today.month
    start = datetime(y, m, 1).date()
    if m == 12:
        end = datetime(y + 1, 1, 1).date() - timedelta(days=1)
    else:
        end = datetime(y, m + 1, 1).date() - timedelta(days=1)
    if end > today:
        end = today
    return start, end


def _filter(df, col, start, end):
    if df.empty or col not in df.columns:
        return pd.DataFrame()
    mask = (df[col].dt.date >= start) & (df[col].dt.date <= end)
    return df[mask]


def _prepare(leads, appts, sales, disq):
    # Leads
    if not leads.empty and COL_LEAD_DATE in leads.columns:
        leads[COL_LEAD_DATE] = pd.to_datetime(leads[COL_LEAD_DATE], dayfirst=True, errors="coerce")
    leads = normalize_sdr(leads, COL_LEAD_SDR)
    if not leads.empty and COL_LEAD_SCORE in leads.columns:
        leads["is_mql"] = leads[COL_LEAD_SCORE].isin(MQL_SCORES)

    # Appointments
    if not appts.empty and COL_APPT_DATE in appts.columns:
        appts[COL_APPT_DATE] = pd.to_datetime(appts[COL_APPT_DATE], dayfirst=True, errors="coerce")
    appts = normalize_sdr(appts, COL_APPT_SDR)
    appts = normalize_closer(appts, COL_APPT_CLOSER)

    # Sales
    if not sales.empty and COL_SALE_DATE in sales.columns:
        sales[COL_SALE_DATE] = pd.to_datetime(sales[COL_SALE_DATE], dayfirst=True, errors="coerce")
    sales = _normalize_product(sales, COL_SALE_PRODUCT)
    sales = normalize_closer(sales, COL_SALE_CLOSER)
    sales = normalize_sdr(sales, COL_SALE_SDR)
    if not sales.empty:
        if COL_SALE_AMOUNT in sales.columns:
            sales["amount"] = sales[COL_SALE_AMOUNT].apply(parse_currency)
        else:
            sales["amount"] = 0.0
        if COL_SALE_CASH in sales.columns:
            sales["cash"] = sales[COL_SALE_CASH].apply(parse_currency)
        else:
            sales["cash"] = 0.0

    # Disqualified
    if not disq.empty and COL_DQ_DATE in disq.columns:
        disq[COL_DQ_DATE] = pd.to_datetime(disq[COL_DQ_DATE], dayfirst=True, errors="coerce")
    disq = normalize_sdr(disq, COL_DQ_SDR)

    return leads, appts, sales, disq


# ── Analysis functions ─────────────────────────────────────────────────


def _score_by_stage(leads, appts, sales, disq):
    """Score distribution at each funnel stage + conversion rates per score."""
    scores_order = ["Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado"]

    def score_dist(df, col=COL_LEAD_SCORE):
        if df.empty or col not in df.columns:
            return {}
        counts = df[col].value_counts().to_dict()
        total = len(df)
        return {s: {"count": counts.get(s, 0),
                     "pct": round(counts.get(s, 0) / total * 100, 1) if total else 0}
                for s in scores_order if counts.get(s, 0) > 0}

    # Score distribution per stage
    leads_dist = score_dist(leads)
    disq_dist = score_dist(disq, COL_DQ_SCORE)

    # For appointments/sales, cross-reference with lead score via name matching
    lead_score_map = {}
    if not leads.empty and COL_LEAD_NAME in leads.columns and COL_LEAD_SCORE in leads.columns:
        for _, r in leads.iterrows():
            key = normalize_name(r.get(COL_LEAD_NAME, ""))
            if key:
                lead_score_map[key] = r.get(COL_LEAD_SCORE, "")

    def enrich_score(df, name_col):
        if df.empty or name_col not in df.columns:
            return df
        df = df.copy()
        df["_score"] = df[name_col].apply(
            lambda n: lead_score_map.get(normalize_name(n), "Desconhecido")
        )
        return df

    appts_enriched = enrich_score(appts, COL_APPT_LEAD)
    sales_enriched = enrich_score(sales, COL_SALE_LEAD)

    appts_dist = score_dist(appts_enriched, "_score") if not appts_enriched.empty else {}
    sales_dist = score_dist(sales_enriched, "_score") if not sales_enriched.empty else {}

    # Conversion rate by score: what % of leads with score X reach each stage
    conversion_by_score = []
    if not leads.empty and COL_LEAD_SCORE in leads.columns:
        for score in scores_order:
            score_leads = leads[leads[COL_LEAD_SCORE] == score]
            n_leads = len(score_leads)
            if n_leads == 0:
                continue

            # Count how many of these leads appear in appointments
            n_appts = 0
            n_sales = 0
            if not appts_enriched.empty and "_score" in appts_enriched.columns:
                n_appts = len(appts_enriched[appts_enriched["_score"] == score])
            if not sales_enriched.empty and "_score" in sales_enriched.columns:
                n_sales = len(sales_enriched[sales_enriched["_score"] == score])

            # Count disqualified
            n_disq = 0
            if not disq.empty and COL_DQ_SCORE in disq.columns:
                n_disq = len(disq[disq[COL_DQ_SCORE] == score])

            conversion_by_score.append({
                "score": score,
                "leads": n_leads,
                "agendamentos": n_appts,
                "vendas": n_sales,
                "desqualificados": n_disq,
                "taxa_agendamento": round(n_appts / n_leads * 100, 1) if n_leads else 0,
                "taxa_venda": round(n_sales / n_leads * 100, 1) if n_leads else 0,
                "taxa_desqualificacao": round(n_disq / n_leads * 100, 1) if n_leads else 0,
            })

    return {
        "stages": {
            "leads": leads_dist,
            "desqualificados": disq_dist,
            "agendamentos": appts_dist,
            "vendas": sales_dist,
        },
        "conversion_by_score": conversion_by_score,
    }


def _product_by_sdr(sales, appts):
    """Product distribution by SDR — which SDR sells which product."""
    if sales.empty or COL_SALE_PRODUCT not in sales.columns or COL_SALE_SDR not in sales.columns:
        return {"available": False}

    sdrs = sorted(sales[COL_SALE_SDR].dropna().unique().tolist())
    sdrs = [s for s in sdrs if s.strip()]
    products = sorted(sales[COL_SALE_PRODUCT].dropna().unique().tolist())
    products = [p for p in products if p.strip()]

    matrix = []
    for sdr in sdrs:
        sdr_sales = sales[sales[COL_SALE_SDR] == sdr]
        total = len(sdr_sales)
        total_fat = sdr_sales["amount"].sum()
        row = {
            "sdr": sdr,
            "total_vendas": total,
            "total_faturamento": round(total_fat, 2),
            "products": [],
        }
        for prod in products:
            prod_sales = sdr_sales[sdr_sales[COL_SALE_PRODUCT] == prod]
            n = len(prod_sales)
            fat = prod_sales["amount"].sum()
            row["products"].append({
                "produto": prod,
                "vendas": n,
                "faturamento": round(fat, 2),
                "pct_vendas": round(n / total * 100, 1) if total else 0,
            })
        matrix.append(row)

    # Global product mix
    total_all = len(sales)
    global_mix = []
    for prod in products:
        ps = sales[sales[COL_SALE_PRODUCT] == prod]
        n = len(ps)
        fat = ps["amount"].sum()
        global_mix.append({
            "produto": prod,
            "vendas": n,
            "faturamento": round(fat, 2),
            "pct": round(n / total_all * 100, 1) if total_all else 0,
            "ticket_medio": round(fat / n, 2) if n else 0,
        })

    return {
        "available": True,
        "sdrs": matrix,
        "products": products,
        "global_mix": global_mix,
    }


def _profile_comparison(leads, sales, disq):
    """Compare profile of disqualified vs closed leads.

    Analyzes: score distribution, SDR origin, reasons for disqualification,
    and characteristics of who converts vs who doesn't.
    """
    total_leads = len(leads)
    total_sales = len(sales)
    total_disq = len(disq)

    # Score comparison: disqualified vs sold
    score_comparison = []
    scores_order = ["Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado"]

    # Build lead score → sale map
    lead_score_map = {}
    if not leads.empty and COL_LEAD_NAME in leads.columns and COL_LEAD_SCORE in leads.columns:
        for _, r in leads.iterrows():
            key = normalize_name(r.get(COL_LEAD_NAME, ""))
            if key:
                lead_score_map[key] = r.get(COL_LEAD_SCORE, "")

    # Score of sold leads
    sale_scores = {}
    if not sales.empty and COL_SALE_LEAD in sales.columns:
        for _, r in sales.iterrows():
            key = normalize_name(r.get(COL_SALE_LEAD, ""))
            score = lead_score_map.get(key, "Desconhecido")
            sale_scores[score] = sale_scores.get(score, 0) + 1

    # Score of disqualified leads
    disq_scores = {}
    if not disq.empty and COL_DQ_SCORE in disq.columns:
        disq_scores = disq[COL_DQ_SCORE].value_counts().to_dict()

    for score in scores_order:
        n_sold = sale_scores.get(score, 0)
        n_disq = disq_scores.get(score, 0)
        score_comparison.append({
            "score": score,
            "vendas": n_sold,
            "desqualificados": n_disq,
            "pct_vendas": round(n_sold / total_sales * 100, 1) if total_sales else 0,
            "pct_desqualificados": round(n_disq / total_disq * 100, 1) if total_disq else 0,
        })

    # SDR origin comparison
    sdr_comparison = []
    sdr_names = set()
    if not leads.empty and COL_LEAD_SDR in leads.columns:
        sdr_names |= set(leads[COL_LEAD_SDR].dropna().unique())

    for sdr in sorted(sdr_names):
        if not sdr or not str(sdr).strip():
            continue
        sdr_leads = len(leads[leads[COL_LEAD_SDR] == sdr]) if not leads.empty else 0
        sdr_disq = len(disq[disq[COL_DQ_SDR] == sdr]) if not disq.empty and COL_DQ_SDR in disq.columns else 0

        # Sales attributed to this SDR
        sdr_sales = 0
        sdr_fat = 0.0
        if not sales.empty and COL_SALE_SDR in sales.columns:
            s = sales[sales[COL_SALE_SDR] == sdr]
            sdr_sales = len(s)
            sdr_fat = s["amount"].sum()

        taxa_conv = round(sdr_sales / sdr_leads * 100, 1) if sdr_leads > 0 else 0
        taxa_disq = round(sdr_disq / sdr_leads * 100, 1) if sdr_leads > 0 else 0

        sdr_comparison.append({
            "sdr": sdr,
            "leads": sdr_leads,
            "vendas": sdr_sales,
            "faturamento": round(sdr_fat, 2),
            "desqualificados": sdr_disq,
            "taxa_conversao": taxa_conv,
            "taxa_desqualificacao": taxa_disq,
        })

    # Disqualification reasons
    dq_reasons = []
    if not disq.empty and COL_DQ_REASON in disq.columns:
        reasons = disq[COL_DQ_REASON].astype(str).str.strip().value_counts().to_dict()
        for reason, count in reasons.items():
            if not reason or reason == "nan" or reason == "":
                reason = "Sem motivo informado"
            dq_reasons.append({
                "reason": reason,
                "count": count,
                "pct": round(count / total_disq * 100, 1) if total_disq else 0,
            })
        dq_reasons.sort(key=lambda x: x["count"], reverse=True)

    # Ticket medio by score (for sold leads)
    ticket_by_score = []
    if not sales.empty and COL_SALE_LEAD in sales.columns:
        for score in scores_order:
            score_sale_amounts = []
            for _, r in sales.iterrows():
                key = normalize_name(r.get(COL_SALE_LEAD, ""))
                if lead_score_map.get(key, "Desconhecido") == score:
                    score_sale_amounts.append(r.get("amount", 0))
            if score_sale_amounts:
                ticket_by_score.append({
                    "score": score,
                    "ticket_medio": round(sum(score_sale_amounts) / len(score_sale_amounts), 2),
                    "total_faturamento": round(sum(score_sale_amounts), 2),
                    "vendas": len(score_sale_amounts),
                })

    return {
        "total_leads": total_leads,
        "total_sales": total_sales,
        "total_disqualified": total_disq,
        "taxa_conversao_global": round(total_sales / total_leads * 100, 1) if total_leads else 0,
        "taxa_desqualificacao_global": round(total_disq / total_leads * 100, 1) if total_leads else 0,
        "score_comparison": score_comparison,
        "sdr_comparison": sdr_comparison,
        "dq_reasons": dq_reasons[:10],
        "ticket_by_score": ticket_by_score,
    }


# ── Handler ─────────────────────────────────────────────────────────────


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            year = qs.get("year", [None])[0]
            month = qs.get("month", [None])[0]
            period = qs.get("period", ["month"])[0]

            leads, appts, sales, disq = _fetch_sheets()
            leads, appts, sales, disq = _prepare(leads, appts, sales, disq)

            start, end = _get_date_range(period, year, month)

            p_leads = _filter(leads, COL_LEAD_DATE, start, end)
            p_appts = _filter(appts, COL_APPT_DATE, start, end)
            p_sales = _filter(sales, COL_SALE_DATE, start, end)
            p_disq = _filter(disq, COL_DQ_DATE, start, end)

            data = {
                "available": True,
                "period_label": f"{start.strftime('%d/%m/%Y')} — {end.strftime('%d/%m/%Y')}",
                "score_by_stage": _score_by_stage(p_leads, p_appts, p_sales, p_disq),
                "product_by_sdr": _product_by_sdr(p_sales, p_appts),
                "profile_comparison": _profile_comparison(p_leads, p_sales, p_disq),
                "last_updated": (datetime.utcnow() - timedelta(hours=3)).strftime("%d/%m/%Y %H:%M"),
            }

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("funnel_analysis error")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Erro ao processar analise de funil"}).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
