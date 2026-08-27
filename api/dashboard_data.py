"""API endpoint — returns aggregated dashboard data as JSON.

Reads from Google Sheets (Planilha Unificada | Datalake Órbita) and computes
all metrics required by the Dashboard Gerencial PRD.
"""

import json
import os
import logging
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs
from statistics import median

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

logger = logging.getLogger(__name__)

# ── Config ──────────────────────────────────────────────────────────────────

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEET_LEADS = "Leads"
SHEET_APPOINTMENTS = "Agendamentos"
SHEET_SALES = "Vendas"
SHEET_ADS = "Tráfego"
SHEET_ATTENDANCE = "Comparecimentos"
SHEET_LOST = "Perdidos"

# Column mappings — Ads (Stract / Meta Ads)
COL_ADS_DATE = "Date"
COL_ADS_SPEND = "Spend (Cost, Amount Spent)"
COL_ADS_LEADS = "Action FB Pixel Lead (Offsite Conversion)"

# Column mappings — Attendance (Comparecimentos)
COL_ATT_STATUS = "Status"
COL_ATT_SDR = "SDR (Pré-Vendas)"
COL_ATT_CLOSER = "Closer (Vendas)"
COL_ATT_DATE = "Data do Agendamento"

# Column mappings — Lost (Perdidos)
COL_LOST_DATE = "Data"
COL_LOST_REASON = "Motivo da Perda"
COL_LOST_SDR = "SDR"
COL_LOST_SCORE = "Score Lead"
COL_ADS_CPL = "Cost Per Action Leads"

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
COL_SALE_PAYMENT = "Método de Pagamento"

# ── Metas mensais (espelhadas de config.py do projeto principal) ─────────

METAS_SQUAD = {  # Junho 2026 — espelha lib/config.ts METAS_SQUAD
    "faturamento": 3095568,
    "leads": 2250,
    "leads_validos": 1868,
    "mqls": 743,
    "agendamentos": 299,
    "vendas": 111,
    "ticket_medio": 28000,
}

# 4 SDRs (Junho 2026). SDR não tem meta de fechamento (só closer).
# Conversao esperada: 14.85% leads→agendamentos
METAS_SDR = {
    "Ana Carolina":      {"agendamentos": 90,  "faturamento": 1100000},
    "Vitória Camargo":    {"agendamentos": 112, "faturamento": 770000},
    "Bianca Teixeira": {"agendamentos": 55,  "faturamento": 260000},
    "Fernanda Teixeira":    {"agendamentos": 42,  "faturamento": 150000},
}

# Metas por granularidade
META_SDR_DIARIA = 6
META_SDR_SEMANAL = 27
META_TEAM_DIARIA = 16
META_TEAM_SEMANAL = 81
META_CONVERSAO_LEADS_AGEND = 14.85

# Metas squad por periodo (para o filtro de data)
# Junho 2026 — derivado do squad (faturamento 3.095.568 / leads 2250 / mqls 743 / vendas 111)
METAS_BY_PERIOD = {
    "today": {
        "faturamento": round(3095568 / 22),  # ~141k/dia
        "leads": round(2250 / 22),
        "mqls": round(743 / 22),
        "agendamentos": round(299 / 22),  # meta diaria time
        "vendas": round(111 / 22),
    },
    "yesterday": {
        "faturamento": round(3095568 / 22),
        "leads": round(2250 / 22),
        "mqls": round(743 / 22),
        "agendamentos": round(299 / 22),
        "vendas": round(111 / 22),
    },
    "this_week": {
        "faturamento": round(3095568 / 4.4),  # ~4.4 semanas no mes
        "leads": round(2250 / 4.4),
        "mqls": round(743 / 4.4),
        "agendamentos": round(299 / 4.4),  # meta semanal time
        "vendas": round(111 / 4.4),
    },
    "last_week": {
        "faturamento": round(3095568 / 4.4),
        "leads": round(2250 / 4.4),
        "mqls": round(743 / 4.4),
        "agendamentos": round(299 / 4.4),
        "vendas": round(111 / 4.4),
    },
}

# 4 closers (Junho 2026)
METAS_CLOSER = {
    "Helena Bracco":        {"faturamento": 930000, "fechamentos": 35},
    "Marina Rocha":      {"faturamento": 829000, "fechamentos": 28},
    "Julia Rocha":     {"faturamento": 746000, "fechamentos": 29},
    "João Pedro Nunes":  {"faturamento": 591000, "fechamentos": 19},
}

# Aliases CASE-INSENSITIVE: chave sempre lowercase+trimmed → nome canonico
SDR_ALIASES = {
    "vitoria aguiar":           "Vitória Camargo",
    "vitória aguiar":           "Vitória Camargo",
    "vitoria de aguiar camargo": "Vitória Camargo",
    "vitoria camargo":          "Vitória Camargo",
    "vitoria nogueira":         "Vitória Nogueira",
    "vitória nogueira":         "Vitória Nogueira",
    "julia rocha":           "Julia Rocha",
    "júlia rocha":           "Julia Rocha",
    "livia souza":             "Lívia Souza",
    "lívia souza":             "Lívia Souza",
    "ana carolina":            "Ana Carolina",
}

# Aliases CLOSER: normaliza variantes de nome (acentos, grafias)
CLOSER_ALIASES = {
    "júlia rocha":     "Julia Rocha",
    "julia rocha":     "Julia Rocha",
    "helena bracco":        "Helena Bracco",
    "marina rocha":      "Marina Rocha",
    "joão pedro nunes":  "João Pedro Nunes",
    "joao pedro nunes":  "João Pedro Nunes",
    "beatriz kohl":       "Beatriz Kohl",
}

# Produtos: normaliza case sensitivity (ex: "PDA Pro" vs "PDA PRO")
PRODUCT_CANONICAL = {
    "pda pro":     "PDA Pro",
    "pda starter": "PDA Starter",
    "atm":         "AUR",
}

SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]


# ── In-memory cache ────────────────────────────────────────────────────────
# TTL de 5 minutos. Elimina 3 chamadas Google Sheets por request.
# Serverless functions no Vercel podem reusar a mesma instancia por varios
# requests consecutivos — o cache persiste entre eles.

import time as _time

_CACHE_TTL = 300  # 5 minutos
_cache = {
    "data": None,       # tuple (leads_df, appts_df, sales_df)
    "timestamp": 0,     # epoch seconds
}


# ── Sheets client ───────────────────────────────────────────────────────────

def _fetch_sheets_raw():
    """Busca dados crus do Google Sheets (3 API calls + OAuth)."""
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

    return (to_df(SHEET_LEADS), to_df(SHEET_APPOINTMENTS), to_df(SHEET_SALES),
            to_df(SHEET_ADS), to_df(SHEET_ATTENDANCE), to_df(SHEET_LOST))


def _fetch_sheets():
    """Retorna dados com cache de 5 minutos.
    - Cache HIT (<5 min): retorna dados em ~0ms (zero Sheets API)
    - Cache MISS (>5 min): busca do Sheets (~3s), atualiza cache
    """
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _CACHE_TTL:
        return _cache["data"]

    data = _fetch_sheets_raw()  # (leads, appts, sales, ads)
    _cache["data"] = data
    _cache["timestamp"] = now
    return data


# ── Data prep ───────────────────────────────────────────────────────────────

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


import unicodedata as _uc

def _strip_accents(s):
    """Remove ALL accents: é→e, ã→a, ç→c, etc. Handles any Unicode form."""
    return "".join(c for c in _uc.normalize("NFD", s) if _uc.category(c) != "Mn")

# Pre-compute accent-stripped alias keys for O(1) lookup
_SDR_ALIASES_STRIPPED = {_strip_accents(k): v for k, v in SDR_ALIASES.items()}
_CLOSER_ALIASES_STRIPPED = {_strip_accents(k): v for k, v in CLOSER_ALIASES.items()}


def _normalize_sdr(df, col):
    """Normaliza nomes de SDR — accent-insensitive, case-insensitive."""
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    keys = original.str.lower().apply(_strip_accents)
    df[col] = keys.map(_SDR_ALIASES_STRIPPED).fillna(original)
    return df


def _normalize_closer(df, col):
    """Normaliza nomes de closer — accent-insensitive, case-insensitive."""
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    keys = original.str.lower().apply(_strip_accents)
    df[col] = keys.map(_CLOSER_ALIASES_STRIPPED).fillna(original)
    return df


def _normalize_product(df, col):
    """Normaliza nomes de produto (ex: 'PDA PRO' → 'PDA Pro')."""
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    lowered = original.str.lower()
    df[col] = lowered.map(PRODUCT_CANONICAL).fillna(original)
    return df


def _prepare(leads, appts, sales, ads, attendance, lost):
    leads = _parse_date(leads, COL_LEAD_DATE)
    leads = _normalize_sdr(leads, COL_LEAD_SDR)
    if COL_LEAD_SCORE in leads.columns:
        leads["is_mql"] = leads[COL_LEAD_SCORE].isin(MQL_SCORES)

    appts = _parse_date(appts, COL_APPT_DATE)
    appts = _normalize_sdr(appts, COL_APPT_SDR)
    appts = _normalize_closer(appts, COL_APPT_CLOSER)

    sales = _parse_date(sales, COL_SALE_DATE)
    sales = _normalize_product(sales, COL_SALE_PRODUCT)
    sales = _normalize_closer(sales, COL_SALE_CLOSER)
    if COL_SALE_AMOUNT in sales.columns:
        sales["amount"] = sales[COL_SALE_AMOUNT].apply(_parse_currency)
    else:
        sales["amount"] = 0.0
    if COL_SALE_CASH in sales.columns:
        sales["cash"] = sales[COL_SALE_CASH].apply(_parse_currency)
    else:
        sales["cash"] = 0.0

    # Ads — parse date (format dd-mm-yyyy or dd/mm/yyyy) and spend
    if not ads.empty and COL_ADS_DATE in ads.columns:
        ads[COL_ADS_DATE] = pd.to_datetime(
            ads[COL_ADS_DATE].astype(str).str.replace("-", "/"),
            dayfirst=True, errors="coerce"
        )
    if not ads.empty and COL_ADS_SPEND in ads.columns:
        ads["spend"] = ads[COL_ADS_SPEND].astype(str).apply(_parse_currency)
    else:
        if not ads.empty:
            ads["spend"] = 0.0

    # Attendance (Comparecimentos)
    attendance = _parse_date(attendance, COL_ATT_DATE)
    attendance = _normalize_closer(attendance, COL_ATT_CLOSER)

    # Lost (Perdidos) — datas em formato dd-mm-yyyy HH:MM:SS
    if not lost.empty and COL_LOST_DATE in lost.columns:
        lost[COL_LOST_DATE] = pd.to_datetime(
            lost[COL_LOST_DATE].astype(str).str.strip(),
            dayfirst=True, errors="coerce"
        )

    return leads, appts, sales, ads, attendance, lost


# ── Period logic ────────────────────────────────────────────────────────────

def _today_brt():
    """Retorna a data de hoje no fuso de Sao Paulo (BRT/BRST).
    Vercel roda em UTC; sem essa correcao, o corte de dia fica 3h adiantado."""
    utc_now = datetime.utcnow()
    brt_now = utc_now - timedelta(hours=3)
    return brt_now.date()


def _get_date_range(period, year, quarter, month, semester):
    today = _today_brt()
    y = int(year) if year else today.year

    if period == "today":
        start = today
        end = today
        cs = today - timedelta(days=1)
        ce = cs
        return start, end, cs, ce

    if period == "yesterday":
        yesterday = today - timedelta(days=1)
        start = yesterday
        end = yesterday
        cs = yesterday - timedelta(days=1)
        ce = cs
        return start, end, cs, ce

    if period == "this_week":
        # Segunda a hoje
        start = today - timedelta(days=today.weekday())
        end = today
        # Semana anterior para comparacao
        cs = start - timedelta(days=7)
        ce = start - timedelta(days=1)
        return start, end, cs, ce

    if period == "last_week":
        # Segunda a domingo da semana passada
        this_monday = today - timedelta(days=today.weekday())
        start = this_monday - timedelta(days=7)
        end = this_monday - timedelta(days=1)
        cs = start - timedelta(days=7)
        ce = start - timedelta(days=1)
        return start, end, cs, ce

    if period == "month":
        m = int(month) if month else today.month
        start = datetime(y, m, 1).date()
        if m == 12:
            end = datetime(y + 1, 1, 1).date() - timedelta(days=1)
        else:
            end = datetime(y, m + 1, 1).date() - timedelta(days=1)
        if end > today:
            end = today

        # ── MTD FIX: comparar MESMOS DIAS TRANSCORRIDOS ──────────
        # Problema anterior: comparava 2 dias de abril com 31 de marco
        # Correcao: se estamos no dia 2 de abril, comparamos 01-02/mar
        elapsed_days = (end - start).days  # dias transcorridos no mes atual

        if m == 1:
            cs = datetime(y - 1, 12, 1).date()
        else:
            cs = datetime(y, m - 1, 1).date()
        ce = cs + timedelta(days=elapsed_days)  # mesmo numero de dias

        # Garantir que ce nao ultrapasse o fim do mes anterior
        if m == 1:
            last_day_prev = datetime(y, 1, 1).date() - timedelta(days=1)
        else:
            last_day_prev = start - timedelta(days=1)
        if ce > last_day_prev:
            ce = last_day_prev

        return start, end, cs, ce

    if period == "quarter":
        q = int(quarter[1]) if quarter else ((today.month - 1) // 3 + 1)
        sm = (q - 1) * 3 + 1
        start = datetime(y, sm, 1).date()
        em = sm + 2
        if em == 12:
            end = datetime(y + 1, 1, 1).date() - timedelta(days=1)
        else:
            end = datetime(y, em + 1, 1).date() - timedelta(days=1)
        if end > today:
            end = today
        pq = q - 1 if q > 1 else 4
        py = y if q > 1 else y - 1
        psm = (pq - 1) * 3 + 1
        pem = psm + 2
        cs = datetime(py, psm, 1).date()
        if pem == 12:
            ce = datetime(py + 1, 1, 1).date() - timedelta(days=1)
        else:
            ce = datetime(py, pem + 1, 1).date() - timedelta(days=1)
        return start, end, cs, ce

    if period == "semester":
        s = int(semester) if semester else (1 if today.month <= 6 else 2)
        if s == 1:
            start = datetime(y, 1, 1).date()
            end = datetime(y, 7, 1).date() - timedelta(days=1)
        else:
            start = datetime(y, 7, 1).date()
            end = datetime(y + 1, 1, 1).date() - timedelta(days=1)
        if end > today:
            end = today
        if s == 1:
            cs = datetime(y - 1, 7, 1).date()
            ce = datetime(y, 1, 1).date() - timedelta(days=1)
        else:
            cs = datetime(y, 1, 1).date()
            ce = datetime(y, 7, 1).date() - timedelta(days=1)
        return start, end, cs, ce

    # ytd
    start = datetime(y, 1, 1).date()
    end = today
    cs = datetime(y - 1, 1, 1).date()
    ce = datetime(y - 1, today.month, today.day).date()
    return start, end, cs, ce


def _filter(df, col, start, end):
    if df.empty or col not in df.columns:
        return pd.DataFrame()
    mask = (df[col].dt.date >= start) & (df[col].dt.date <= end)
    return df[mask]


# ── Metrics ─────────────────────────────────────────────────────────────────

def _compute_kpis(leads, appts, sales):
    total_leads = len(leads)
    total_mql = int(leads["is_mql"].sum()) if not leads.empty and "is_mql" in leads.columns else 0
    total_appts = len(appts)
    volume_vendas = len(sales)
    faturamento = sales["amount"].sum() if not sales.empty else 0.0
    cash = sales["cash"].sum() if not sales.empty else 0.0
    pct_recebido = round(cash / faturamento * 100, 1) if faturamento > 0 else 0.0
    ticket = round(faturamento / volume_vendas, 2) if volume_vendas > 0 else 0.0
    taxa_agend = round(total_appts / total_leads * 100, 1) if total_leads > 0 else 0.0
    taxa_conv = round(volume_vendas / total_appts * 100, 1) if total_appts > 0 else 0.0

    return {
        "faturamento": round(faturamento, 2),
        "cash_collected": round(cash, 2),
        "pct_recebido": pct_recebido,
        "volume_vendas": volume_vendas,
        "ticket_medio": round(ticket, 2),
        "total_leads": total_leads,
        "total_mql": total_mql,
        "total_agendamentos": total_appts,
        "taxa_agendamento": taxa_agend,
        "taxa_conversao": taxa_conv,
    }


def _compute_delta(cur, prev):
    """Calcula variacao percentual entre periodos.

    Regras:
    - prev=0 e cur>0  → None (sem base para comparar, nao mostra delta)
    - prev=0 e cur=0  → 0.0  (sem mudanca)
    - prev>0           → (cur-prev)/prev arredondado a 4 casas
    """
    delta = {}
    for key in ("faturamento", "cash_collected", "volume_vendas",
                "total_leads", "total_mql", "total_agendamentos"):
        c = cur.get(key, 0)
        p = prev.get(key, 0)
        if p == 0:
            delta[key] = None if c > 0 else 0.0
        else:
            delta[key] = round((c - p) / p, 4)
    return delta


def _compute_daily_trend(leads, appts, sales, start, end):
    days = []
    cur = start
    while cur <= end:
        d_leads = int((leads[COL_LEAD_DATE].dt.date == cur).sum()) if not leads.empty else 0
        d_appts = int((appts[COL_APPT_DATE].dt.date == cur).sum()) if not appts.empty else 0
        d_vendas = int((sales[COL_SALE_DATE].dt.date == cur).sum()) if not sales.empty else 0
        day_sales = sales[sales[COL_SALE_DATE].dt.date == cur] if not sales.empty else pd.DataFrame()
        d_fat = float(day_sales["amount"].sum()) if not day_sales.empty else 0.0
        d_cash = float(day_sales["cash"].sum()) if not day_sales.empty else 0.0
        days.append({
            "date": cur.strftime("%d/%m"),
            "leads": d_leads,
            "agendamentos": d_appts,
            "vendas": d_vendas,
            "faturamento": round(d_fat, 2),
            "cash": round(d_cash, 2),
        })
        cur += timedelta(days=1)
    return days


def _compute_top_products(sales, n=3):
    """Top N produtos por faturamento — barras horizontais Pareto."""
    if sales.empty or COL_SALE_PRODUCT not in sales.columns:
        return []
    total = sales["amount"].sum()
    groups = sales.groupby(COL_SALE_PRODUCT)
    rows = []
    for name, g in groups:
        if not name or not str(name).strip():
            continue
        fat = g["amount"].sum()
        rows.append({
            "produto": str(name),
            "faturamento": round(fat, 2),
            "pct": round(fat / total * 100, 1) if total else 0,
        })
    rows.sort(key=lambda x: x["faturamento"], reverse=True)
    return rows[:n]


def _compute_top_closers_by_cash(sales, n=3):
    """Top N closers por Cash Collected — quem colocou mais dinheiro no caixa."""
    if sales.empty or COL_SALE_CLOSER not in sales.columns:
        return []
    groups = sales.groupby(COL_SALE_CLOSER)
    rows = []
    for name, g in groups:
        if not name or not str(name).strip():
            continue
        cash = g["cash"].sum()
        vendas = len(g)
        rows.append({
            "name": str(name),
            "cash": round(cash, 2),
            "vendas": vendas,
        })
    rows.sort(key=lambda x: x["cash"], reverse=True)
    return rows[:n]


def _compute_funnel(leads, appts, sales):
    # Leads validos = Qualificado + Muito Qualificado + Neutro (exclui Semi Desqualificado)
    VALID_SCORES = ("Qualificado", "Muito Qualificado", "Neutro")
    if not leads.empty and COL_LEAD_SCORE in leads.columns:
        valid_leads = leads[leads[COL_LEAD_SCORE].isin(VALID_SCORES)]
    else:
        valid_leads = leads
    total_valid = len(valid_leads)
    total_all = len(leads)

    mql = int(leads["is_mql"].sum()) if not leads.empty and "is_mql" in leads.columns else 0
    total_appts = len(appts)
    total_vendas = len(sales)

    # Taxas de conversão entre etapas (base = leads validos, nao total)
    taxa_lead_mql = round(mql / total_valid * 100, 1) if total_valid > 0 else 0.0
    taxa_mql_agend = round(total_appts / mql * 100, 1) if mql > 0 else 0.0
    taxa_agend_venda = round(total_vendas / total_appts * 100, 1) if total_appts > 0 else 0.0

    return {
        "steps": [
            {"name": "Leads Validos", "value": total_valid},
            {"name": "MQL", "value": mql},
            {"name": "Agendamentos", "value": total_appts},
            {"name": "Vendas", "value": total_vendas},
        ],
        "conversions": [
            {"from": "Leads", "to": "MQL", "rate": taxa_lead_mql},
            {"from": "MQL", "to": "Agendamentos", "rate": taxa_mql_agend},
            {"from": "Agendamentos", "to": "Vendas", "rate": taxa_agend_venda},
        ],
        "total_all_leads": total_all,
        "excluded_semi_desq": total_all - total_valid,
    }


def _compute_forecast_and_metas(kpis, start, end, period="month", year=None, month=None):
    """Compute forecast (projection) and daily goals based on current pace."""
    today = _today_brt()

    # Dias uteis DECORRIDOS (start ate today, so dias uteis)
    elapsed_days = 0
    cur = start
    while cur <= min(end, today):
        if cur.weekday() < 5:
            elapsed_days += 1
        cur += timedelta(days=1)

    # Dias uteis TOTAIS do mes (para forecast)
    # Para periodos diarios/semanais, total_days = dias uteis no periodo
    # Para mensal, total_days = dias uteis do mes inteiro (nao so ate end)
    if period == "month":
        m_num = int(month) if month else today.month
        y_num = int(year) if year else today.year
        month_start = datetime(y_num, m_num, 1).date()
        if m_num == 12:
            month_end = datetime(y_num + 1, 1, 1).date() - timedelta(days=1)
        else:
            month_end = datetime(y_num, m_num + 1, 1).date() - timedelta(days=1)
        total_days = 0
        d = month_start
        while d <= month_end:
            if d.weekday() < 5:
                total_days += 1
            d += timedelta(days=1)
    else:
        # Outros periodos: contar dias uteis de start a end
        total_days = 0
        d = start
        while d <= end:
            if d.weekday() < 5:
                total_days += 1
            d += timedelta(days=1)

    if total_days == 0 or elapsed_days == 0:
        return {"forecast": {}, "metas": {}, "meta_diaria": {}}

    # Pace = current / elapsed BUSINESS days
    pace_fat = kpis["faturamento"] / elapsed_days
    pace_cash = kpis["cash_collected"] / elapsed_days
    pace_vendas = kpis["volume_vendas"] / elapsed_days
    pace_leads = kpis["total_leads"] / elapsed_days
    pace_mql = kpis.get("total_mql", 0) / elapsed_days
    pace_agend = kpis["total_agendamentos"] / elapsed_days

    # Forecast = pace * total business days do MES (nao do periodo filtrado)
    forecast = {
        "faturamento": round(pace_fat * total_days, 2),
        "cash_collected": round(pace_cash * total_days, 2),
        "volume_vendas": round(pace_vendas * total_days),
        "total_leads": round(pace_leads * total_days),
        "total_mql": round(pace_mql * total_days),
        "total_agendamentos": round(pace_agend * total_days),
    }

    # Metas — usar granularidade do periodo selecionado
    period_metas = METAS_BY_PERIOD.get(period)
    if period_metas:
        meta_fat = period_metas["faturamento"]
        meta_leads = period_metas["leads"]
        meta_mqls = period_metas["mqls"]
        meta_agend = period_metas["agendamentos"]
        meta_vendas = period_metas["vendas"]
    else:
        # Mensal / trimestral / ytd — usa meta mensal completa
        meta_fat = METAS_SQUAD["faturamento"]
        meta_leads = METAS_SQUAD["leads"]
        meta_mqls = METAS_SQUAD["mqls"]
        meta_agend = METAS_SQUAD["agendamentos"]
        meta_vendas = METAS_SQUAD.get("vendas", 0)
    meta_fech = meta_vendas if meta_vendas > 0 else sum(m["fechamentos"] for m in METAS_CLOSER.values())

    # MQLs from kpis
    total_mql = 0
    if "total_mql" in kpis:
        total_mql = kpis["total_mql"]

    # Label do periodo para o frontend
    meta_tipo = "diaria" if period in ("today", "yesterday") else "semanal" if period in ("this_week", "last_week") else "mensal"

    metas = {
        "faturamento": meta_fat,
        "leads": meta_leads,
        "leads_validos": METAS_SQUAD.get("leads_validos", meta_leads),
        "meta_tipo": meta_tipo,
        "mqls": meta_mqls,
        "agendamentos": meta_agend,
        "vendas": meta_vendas,
        "fechamentos": meta_fech,
        "ticket_medio_meta": METAS_SQUAD.get("ticket_medio", 0),
        "pct_faturamento": round(kpis["faturamento"] / meta_fat * 100, 1) if meta_fat else 0,
        "pct_leads": round(kpis["total_leads"] / meta_leads * 100, 1) if meta_leads else 0,
        "pct_mqls": round(total_mql / meta_mqls * 100, 1) if meta_mqls else 0,
        "pct_agendamentos": round(kpis["total_agendamentos"] / meta_agend * 100, 1) if meta_agend else 0,
        "pct_fechamentos": round(kpis["volume_vendas"] / meta_fech * 100, 1) if meta_fech else 0,
    }

    # Meta diária = quanto precisa por dia útil restante NO MES
    # Calcular dias uteis restantes ate o FIM do mes (nao ate 'end')
    today = _today_brt()
    if period == "month":
        m_num = int(month) if month else today.month
        y_num = int(year) if year else today.year
        if m_num == 12:
            last_day = datetime(y_num + 1, 1, 1).date() - timedelta(days=1)
        else:
            last_day = datetime(y_num, m_num + 1, 1).date() - timedelta(days=1)
        # Contar dias uteis restantes (de amanha ate fim do mes)
        remaining_days = 0
        d = today + timedelta(days=1)
        while d <= last_day:
            if d.weekday() < 5:
                remaining_days += 1
            d += timedelta(days=1)
    else:
        remaining_days = total_days - elapsed_days
    if remaining_days > 0:
        gap_fat = max(meta_fat - kpis["faturamento"], 0)
        gap_leads = max(meta_leads - kpis["total_leads"], 0)
        gap_mqls = max(meta_mqls - total_mql, 0)
        gap_agend = max(meta_agend - kpis["total_agendamentos"], 0)
        gap_fech = max(meta_fech - kpis["volume_vendas"], 0)
        meta_diaria = {
            "faturamento": round(gap_fat / remaining_days, 2),
            "leads": round(gap_leads / remaining_days, 1),
            "mqls": round(gap_mqls / remaining_days, 1),
            "agendamentos": round(gap_agend / remaining_days, 1),
            "fechamentos": round(gap_fech / remaining_days, 1),
            "dias_restantes": remaining_days,
        }
    else:
        meta_diaria = {
            "faturamento": 0,
            "leads": 0,
            "mqls": 0,
            "agendamentos": 0,
            "fechamentos": 0,
            "dias_restantes": 0,
        }

    return {"forecast": forecast, "metas": metas, "meta_diaria": meta_diaria}


def _normalize_name(name):
    """Normalize a lead name for fuzzy matching: lowercase, strip accents, collapse spaces."""
    import unicodedata
    s = str(name).lower().strip()
    # Remove accents: é→e, ã→a, etc.
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    # Collapse multiple spaces
    s = " ".join(s.split())
    return s


def _compute_negotiation_time(appts, sales):
    if appts.empty or sales.empty:
        return {"media_dias": 0, "mediana_dias": 0, "buckets": []}

    # Build appointment map with normalized keys + first+last fallback
    appt_map = {}       # full normalized name → date
    appt_short = {}     # "first last" → date (fallback)
    if COL_APPT_LEAD in appts.columns:
        for _, r in appts.iterrows():
            key = _normalize_name(r.get(COL_APPT_LEAD, ""))
            if key:
                appt_map[key] = r[COL_APPT_DATE]
                # Also index by first + last name for fuzzy match
                parts = key.split()
                if len(parts) >= 2:
                    short = f"{parts[0]} {parts[-1]}"
                    appt_short[short] = r[COL_APPT_DATE]

    deltas = []
    for _, r in sales.iterrows():
        key = _normalize_name(r.get(COL_SALE_LEAD, ""))
        # Try exact normalized match first, then first+last fallback
        appt_date = appt_map.get(key)
        if not appt_date:
            parts = key.split()
            if len(parts) >= 2:
                short = f"{parts[0]} {parts[-1]}"
                appt_date = appt_short.get(short)
        if appt_date and pd.notna(appt_date) and pd.notna(r[COL_SALE_DATE]):
            diff = (r[COL_SALE_DATE] - appt_date).days
            if 0 <= diff <= 365:
                deltas.append(diff)

    if not deltas:
        return {"media_dias": 0, "mediana_dias": 0, "buckets": []}

    buckets_def = [(0, 7), (8, 14), (15, 30), (31, 60), (61, 999)]
    labels = ["0-7 dias", "8-14 dias", "15-30 dias", "31-60 dias", "60+ dias"]
    buckets = []
    for (lo, hi), label in zip(buckets_def, labels):
        count = sum(1 for d in deltas if lo <= d <= hi)
        buckets.append({
            "range": label,
            "count": count,
            "pct": round(count / len(deltas) * 100, 1),
        })

    return {
        "media_dias": round(sum(deltas) / len(deltas), 1),
        "mediana_dias": round(median(deltas), 1),
        "buckets": buckets,
    }


def _compute_lead_scoring(leads):
    if leads.empty or COL_LEAD_SCORE not in leads.columns:
        return []
    counts = leads[COL_LEAD_SCORE].value_counts().to_dict()
    return [{"label": k, "value": v} for k, v in counts.items() if k]


def _compute_closer_ranking(sales, appts):
    if sales.empty or COL_SALE_CLOSER not in sales.columns:
        return []

    total_vendas = len(sales)
    groups = sales.groupby(COL_SALE_CLOSER)
    rows = []
    for name, g in groups:
        if not name or not str(name).strip():
            continue
        vendas = len(g)
        fat = g["amount"].sum()
        cash = g["cash"].sum()
        # conversão: vendas / agendamentos atribuídos ao closer
        closer_appts = len(appts[appts[COL_APPT_CLOSER] == name]) if not appts.empty and COL_APPT_CLOSER in appts.columns else 0
        conv = round(vendas / closer_appts * 100, 1) if closer_appts > 0 else 0.0
        meta = METAS_CLOSER.get(str(name), {})
        meta_fat = meta.get("faturamento", 0)
        meta_fech = meta.get("fechamentos", 0)
        rows.append({
            "name": str(name),
            "vendas": vendas,
            "pct_total": round(vendas / total_vendas * 100, 1) if total_vendas else 0,
            "faturamento": round(fat, 2),
            "cash_collected": round(cash, 2),
            "conversao": conv,
            "meta_fat": meta_fat,
            "meta_fech": meta_fech,
            "pct_meta_fat": round(fat / meta_fat * 100, 1) if meta_fat > 0 else 0,
            "pct_meta_fech": round(vendas / meta_fech * 100, 1) if meta_fech > 0 else 0,
        })
    rows.sort(key=lambda x: x["faturamento"], reverse=True)
    return rows


def _compute_sdr_ranking(leads, appts, sales):
    sdr_names = set()
    if not leads.empty and COL_LEAD_SDR in leads.columns:
        sdr_names |= set(leads[COL_LEAD_SDR].dropna().unique())

    # build revenue map via lead cross-reference
    lead_sdr_map = {}
    if not leads.empty and COL_LEAD_NAME in leads.columns:
        for _, r in leads.iterrows():
            key = str(r.get(COL_LEAD_NAME, "")).lower().strip()
            if key:
                lead_sdr_map[key] = r.get(COL_LEAD_SDR, "")

    rows = []
    for name in sorted(sdr_names):
        if not name or not str(name).strip():
            continue
        n_leads = len(leads[leads[COL_LEAD_SDR] == name]) if not leads.empty else 0
        n_appts = len(appts[appts[COL_APPT_SDR] == name]) if not appts.empty and COL_APPT_SDR in appts.columns else 0
        conv = round(n_appts / n_leads * 100, 1) if n_leads > 0 else 0.0

        # revenue attributed to this SDR
        sdr_revenue = 0.0
        if not sales.empty:
            for _, r in sales.iterrows():
                key = str(r.get(COL_SALE_LEAD, "")).lower().strip()
                if lead_sdr_map.get(key) == name:
                    sdr_revenue += r.get("amount", 0)

        meta = METAS_SDR.get(str(name), {})
        meta_agend = meta.get("agendamentos", 0)
        meta_fech = meta.get("fechamentos", 0)
        meta_fat = meta.get("faturamento", 0)
        rows.append({
            "name": str(name),
            "leads": n_leads,
            "agendamentos": n_appts,
            "taxa_conversao": conv,
            "faturamento": round(sdr_revenue, 2),
            "meta_agend": meta_agend,
            "meta_fech": meta_fech,
            "meta_fat": meta_fat,
            "pct_meta_agend": round(n_appts / meta_agend * 100, 1) if meta_agend > 0 else 0,
            "pct_meta_fat": round(sdr_revenue / meta_fat * 100, 1) if meta_fat > 0 else 0,
        })
    rows.sort(key=lambda x: x["faturamento"], reverse=True)
    return rows


def _compute_product_mix(sales):
    if sales.empty or COL_SALE_PRODUCT not in sales.columns:
        return []
    total_fat = sales["amount"].sum()
    groups = sales.groupby(COL_SALE_PRODUCT)
    rows = []
    for name, g in groups:
        if not name or not str(name).strip():
            continue
        fat = g["amount"].sum()
        rows.append({
            "produto": str(name),
            "vendas": len(g),
            "faturamento": round(fat, 2),
            "pct_faturamento": round(fat / total_fat * 100, 1) if total_fat else 0,
        })
    rows.sort(key=lambda x: x["faturamento"], reverse=True)
    return rows


def _compute_sparklines(leads, appts, sales):
    """Gera sparklines dos ultimos 30 dias com rolling(7) suavizado.

    Retorna:
      - raw: valores diarios brutos (para tooltips)
      - smooth: media movel 7 dias (para a linha do sparkline)

    Rolling(7) elimina ruido de dia-da-semana e mostra tendencia real.
    """
    today = _today_brt()
    start = today - timedelta(days=29)
    date_range = pd.date_range(start, today)

    def daily_counts(df, date_col):
        if df.empty or date_col not in df.columns:
            return [0] * len(date_range)
        counts = df.groupby(df[date_col].dt.date).size()
        return [int(counts.get(d.date(), 0)) for d in date_range]

    def daily_sums(df, date_col, val_col):
        if df.empty or date_col not in df.columns:
            return [0.0] * len(date_range)
        sums = df.groupby(df[date_col].dt.date)[val_col].sum()
        return [round(float(sums.get(d.date(), 0)), 2) for d in date_range]

    raw_fat = daily_sums(sales, COL_SALE_DATE, "amount")
    raw_leads = daily_counts(leads, COL_LEAD_DATE)
    raw_agend = daily_counts(appts, COL_APPT_DATE)
    raw_vendas = daily_counts(sales, COL_SALE_DATE)

    # Rolling(7) suavizado — min_periods=1 para nao perder os primeiros dias
    def smooth(data):
        s = pd.Series(data)
        return [round(x, 1) for x in s.rolling(7, min_periods=1).mean().tolist()]

    return {
        "faturamento": raw_fat,
        "faturamento_smooth": smooth(raw_fat),
        "leads": raw_leads,
        "leads_smooth": smooth(raw_leads),
        "agendamentos": raw_agend,
        "agendamentos_smooth": smooth(raw_agend),
        "vendas": raw_vendas,
        "vendas_smooth": smooth(raw_vendas),
    }


def _compute_cac(ads, sales, start, end):
    """Calcula CAC e metricas de aquisicao.

    CAC = Gasto total em ads / Numero de clientes adquiridos (vendas).
    Payback = Ticket medio / CAC (em quantos clientes se paga).
    """
    # Filtrar ads pelo periodo
    if ads.empty or COL_ADS_DATE not in ads.columns:
        return {"available": False}

    mask = (ads[COL_ADS_DATE].dt.date >= start) & (ads[COL_ADS_DATE].dt.date <= end)
    p_ads = ads[mask]

    total_spend = p_ads["spend"].sum() if not p_ads.empty and "spend" in p_ads.columns else 0.0
    total_vendas = len(sales)
    total_leads_ads = 0
    if not p_ads.empty and COL_ADS_LEADS in p_ads.columns:
        p_ads_leads = pd.to_numeric(
            p_ads[COL_ADS_LEADS].astype(str).str.replace(".", "").str.replace(",", "."),
            errors="coerce"
        ).fillna(0)
        total_leads_ads = int(p_ads_leads.sum())

    cac = round(total_spend / total_vendas, 2) if total_vendas > 0 else 0
    ticket_medio = 0
    if total_vendas > 0 and not sales.empty:
        ticket_medio = round(sales["amount"].sum() / total_vendas, 2)
    payback_ratio = round(ticket_medio / cac, 1) if cac > 0 else 0
    cpl = round(total_spend / total_leads_ads, 2) if total_leads_ads > 0 else 0

    # Gasto diario — sparkline + gasto de hoje
    daily_spend = []
    today = _today_brt()
    spend_today = 0.0
    if not p_ads.empty:
        for d_date, d_group in p_ads.groupby(p_ads[COL_ADS_DATE].dt.date):
            day_spend = round(float(d_group["spend"].sum()), 2)
            daily_spend.append({"date": d_date.strftime("%d/%m"), "spend": day_spend})
            if d_date == today:
                spend_today = day_spend
        daily_spend.sort(key=lambda x: x["date"])

    # Media diaria de gasto
    elapsed = len(daily_spend) if daily_spend else 1
    avg_daily_spend = round(total_spend / elapsed, 2) if elapsed > 0 else 0

    return {
        "available": True,
        "total_spend": round(total_spend, 2),
        "spend_today": spend_today,
        "avg_daily_spend": avg_daily_spend,
        "daily_spend": daily_spend,
        "cac": cac,
        "cpl": cpl,
        "ticket_medio": ticket_medio,
        "payback_ratio": payback_ratio,
        "total_leads_ads": total_leads_ads,
    }


def _compute_attendance(attendance, start, end):
    """Taxa de comparecimento / no-show / em negociacao / etc.

    Fonte: aba Comparecimentos, coluna Status.
    Valores reais: Reunião Agendada, Em negociação, Compareceu, Ganho,
                   Não compareceu, Perdido, Aquecimento, Sinal/Entrada
    """
    if attendance.empty or COL_ATT_STATUS not in attendance.columns:
        return {"available": False}

    # Filter by period
    if COL_ATT_DATE in attendance.columns:
        mask = (attendance[COL_ATT_DATE].dt.date >= start) & (attendance[COL_ATT_DATE].dt.date <= end)
        att = attendance[mask]
    else:
        att = attendance

    if att.empty:
        return {"available": False}

    total = len(att)
    status_counts = att[COL_ATT_STATUS].astype(str).str.strip().value_counts().to_dict()

    # Mapear status para categorias de comparecimento
    # Compareceu = Compareceu + Ganho + Em negociação (participou da call)
    # Não compareceu = Não compareceu
    # Aguardando = Reunião Agendada (ainda vai acontecer)
    # Perdido = Perdido
    compareceu = sum(v for k, v in status_counts.items()
                     if k.lower() in ("compareceu", "ganho", "em negociação", "em negociacao"))
    no_show = sum(v for k, v in status_counts.items()
                  if "não compareceu" in k.lower() or "nao compareceu" in k.lower())
    agendado = sum(v for k, v in status_counts.items()
                   if "agendada" in k.lower() or "aquecimento" in k.lower() or "sinal" in k.lower())
    perdido = sum(v for k, v in status_counts.items()
                  if k.lower() == "perdido")

    # Total de calls que ja aconteceram (exclui agendadas futuras)
    calls_realizadas = compareceu + no_show + perdido
    taxa_comp = round(compareceu / calls_realizadas * 100, 1) if calls_realizadas > 0 else 0

    breakdown = [
        {"status": "Compareceu", "count": compareceu, "pct": round(compareceu / total * 100, 1)},
        {"status": "Não Compareceu", "count": no_show, "pct": round(no_show / total * 100, 1)},
        {"status": "Agendado", "count": agendado, "pct": round(agendado / total * 100, 1)},
        {"status": "Perdido", "count": perdido, "pct": round(perdido / total * 100, 1)},
    ]
    # Remove categorias com 0
    breakdown = [b for b in breakdown if b["count"] > 0]

    # Por closer
    by_closer = []
    if COL_ATT_CLOSER in att.columns:
        for closer, group in att.groupby(COL_ATT_CLOSER):
            if not closer or not str(closer).strip():
                continue
            t = len(group)
            sc = group[COL_ATT_STATUS].astype(str).str.strip().value_counts().to_dict()
            c = sum(v for k, v in sc.items()
                    if k.lower() in ("compareceu", "ganho", "em negociação", "em negociacao"))
            ns = sum(v for k, v in sc.items()
                     if "não compareceu" in k.lower() or "nao compareceu" in k.lower())
            calls = c + ns
            by_closer.append({
                "name": str(closer).strip(),
                "total": t,
                "compareceu": c,
                "no_show": ns,
                "taxa": round(c / calls * 100, 1) if calls > 0 else 0,
            })
        by_closer.sort(key=lambda x: x["taxa"], reverse=True)

    return {
        "available": True,
        "total": total,
        "calls_realizadas": calls_realizadas,
        "breakdown": breakdown,
        "taxa_comparecimento": taxa_comp,
        "by_closer": by_closer,
    }


def _compute_loss_reasons(lost, start, end):
    """Motivos de perda — aba Perdidos.

    Retorna ranking dos motivos mais frequentes.
    """
    if lost.empty or COL_LOST_REASON not in lost.columns:
        return {"available": False}

    # Filter by period — tentar filtrar, se nao der usa tudo
    p_lost = lost
    try:
        if COL_LOST_DATE in lost.columns and lost[COL_LOST_DATE].notna().any():
            mask = (lost[COL_LOST_DATE].dt.date >= start) & (lost[COL_LOST_DATE].dt.date <= end)
            filtered = lost[mask]
            if not filtered.empty:
                p_lost = filtered
            # Se filtrado ficou vazio, usa tudo (dados sem data no periodo)
    except Exception:
        pass

    if p_lost.empty:
        return {"available": False}

    total = len(p_lost)
    reasons = p_lost[COL_LOST_REASON].astype(str).str.strip().value_counts().to_dict()
    breakdown = []
    for reason, count in reasons.items():
        if not reason or reason == "" or reason == "nan":
            reason = "Sem motivo informado"
        breakdown.append({
            "reason": reason,
            "count": count,
            "pct": round(count / total * 100, 1),
        })
    breakdown.sort(key=lambda x: x["count"], reverse=True)

    # Por SDR
    by_sdr = []
    if COL_LOST_SDR in p_lost.columns:
        for sdr, group in p_lost.groupby(COL_LOST_SDR):
            if not sdr or not str(sdr).strip():
                continue
            by_sdr.append({"name": str(sdr).strip(), "count": len(group)})
        by_sdr.sort(key=lambda x: x["count"], reverse=True)

    return {
        "available": True,
        "total": total,
        "reasons": breakdown[:10],  # top 10
        "by_sdr": by_sdr,
    }


def _compute_payment_methods(sales):
    if sales.empty or COL_SALE_PAYMENT not in sales.columns:
        return []
    groups = sales.groupby(COL_SALE_PAYMENT)
    rows = []
    for name, g in groups:
        if not name or not str(name).strip():
            continue
        fat = g["amount"].sum()
        cash = g["cash"].sum()
        rows.append({
            "metodo": str(name),
            "vendas": len(g),
            "faturamento": round(fat, 2),
            "cash_collected": round(cash, 2),
            "pct_recebido": round(cash / fat * 100, 1) if fat else 0,
        })
    rows.sort(key=lambda x: x["faturamento"], reverse=True)
    return rows


def _normalize_name_str(name):
    """Normalize a single name string via closer/SDR aliases (accent-insensitive)."""
    s = str(name).strip()
    key = _strip_accents(s.lower())
    return _CLOSER_ALIASES_STRIPPED.get(key, _SDR_ALIASES_STRIPPED.get(key, s))


def _sanitize_cached_names(data):
    """Post-process pipeline cache to ensure name consistency.
    Fixes Unicode decomposition issues from Google Sheets."""
    if not isinstance(data, dict):
        return data

    # Deduplicate and normalize filter lists
    if "filters" in data:
        for key in ("closers", "sdrs"):
            if key in data["filters"]:
                seen = {}
                for name in data["filters"][key]:
                    canonical = _normalize_name_str(name)
                    if canonical not in seen:
                        seen[canonical] = canonical
                data["filters"][key] = sorted(seen.values())

    # Normalize closer names in ranking
    if "closers" in data:
        merged = {}
        for c in data["closers"]:
            canonical = _normalize_name_str(c.get("name", ""))
            if canonical in merged:
                m = merged[canonical]
                m["vendas"] += c.get("vendas", 0)
                m["faturamento"] += c.get("faturamento", 0)
                m["cash_collected"] += c.get("cash_collected", 0)
            else:
                merged[canonical] = {**c, "name": canonical}
        # Recalc pct_total and resort
        total_v = sum(m["vendas"] for m in merged.values()) or 1
        for m in merged.values():
            m["pct_total"] = round(m["vendas"] / total_v * 100, 1)
            meta_fat = METAS_CLOSER.get(m["name"], {}).get("faturamento", 0)
            meta_fech = METAS_CLOSER.get(m["name"], {}).get("fechamentos", 0)
            m["meta_fat"] = meta_fat
            m["meta_fech"] = meta_fech
            m["pct_meta_fat"] = round(m["faturamento"] / meta_fat * 100, 1) if meta_fat > 0 else 0
            m["pct_meta_fech"] = round(m["vendas"] / meta_fech * 100, 1) if meta_fech > 0 else 0
        data["closers"] = sorted(merged.values(), key=lambda x: x["faturamento"], reverse=True)

    return data


# ── Handler ─────────────────────────────────────────────────────────────────

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            period = qs.get("period", ["month"])[0]
            year = qs.get("year", [None])[0]
            quarter = qs.get("quarter", [None])[0]
            month = qs.get("month", [None])[0]
            semester = qs.get("semester", [None])[0]
            sdr_filter = qs.get("sdr", [None])[0]
            closer_filter = qs.get("closer", [None])[0]
            product_filter = qs.get("product", [None])[0]

            # TRY CACHE FIRST (pipeline pre-computed data)
            try:
                import sys as _sys
                _sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
                from pipeline import store as _store
                today = _today_brt()
                cache_key = f"dashboard/{period}/{year or today.year}-{int(month or today.month):02d}"
                cached = _store.read(cache_key, max_age=900)
                if cached and not sdr_filter and not closer_filter and not product_filter:
                    # Sanitize cached names (pipeline may have un-normalized data)
                    try:
                        cached = _sanitize_cached_names(cached)
                        cached["_v"] = "32ad12e"
                    except Exception as _san_err:
                        logger.exception("sanitize_cached_names failed")
                        cached["_sanitize_error"] = str(_san_err)
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
                    self.end_headers()
                    self.wfile.write(json.dumps(cached, ensure_ascii=False).encode("utf-8"))
                    return
            except Exception:
                pass  # fallback to live computation

            leads, appts, sales, ads, attendance, lost = _fetch_sheets()
            leads, appts, sales, ads, attendance, lost = _prepare(leads, appts, sales, ads, attendance, lost)

            start, end, comp_start, comp_end = _get_date_range(
                period, year, quarter, month, semester
            )

            # filter by period
            p_leads = _filter(leads, COL_LEAD_DATE, start, end)
            p_appts = _filter(appts, COL_APPT_DATE, start, end)
            p_sales = _filter(sales, COL_SALE_DATE, start, end)

            # comparison period
            c_leads = _filter(leads, COL_LEAD_DATE, comp_start, comp_end)
            c_appts = _filter(appts, COL_APPT_DATE, comp_start, comp_end)
            c_sales = _filter(sales, COL_SALE_DATE, comp_start, comp_end)

            # apply secondary filters
            if sdr_filter:
                if not p_leads.empty and COL_LEAD_SDR in p_leads.columns:
                    p_leads = p_leads[p_leads[COL_LEAD_SDR] == sdr_filter]
                if not p_appts.empty and COL_APPT_SDR in p_appts.columns:
                    p_appts = p_appts[p_appts[COL_APPT_SDR] == sdr_filter]
                if not p_sales.empty and COL_SALE_SDR in p_sales.columns:
                    p_sales = p_sales[p_sales[COL_SALE_SDR] == sdr_filter]
            if closer_filter:
                if not p_sales.empty and COL_SALE_CLOSER in p_sales.columns:
                    p_sales = p_sales[p_sales[COL_SALE_CLOSER] == closer_filter]
                if not p_appts.empty and COL_APPT_CLOSER in p_appts.columns:
                    p_appts = p_appts[p_appts[COL_APPT_CLOSER] == closer_filter]
            if product_filter:
                if not p_sales.empty and COL_SALE_PRODUCT in p_sales.columns:
                    p_sales = p_sales[p_sales[COL_SALE_PRODUCT] == product_filter]

            kpis = _compute_kpis(p_leads, p_appts, p_sales)
            comp_kpis = _compute_kpis(c_leads, c_appts, c_sales)

            # collect filter options from period-filtered data (not full dataset)
            # This ensures only people/products with activity in the period are shown
            all_sdrs = sorted(p_leads[COL_LEAD_SDR].dropna().unique().tolist()) if not p_leads.empty and COL_LEAD_SDR in p_leads.columns else []
            all_closers = sorted(p_sales[COL_SALE_CLOSER].dropna().unique().tolist()) if not p_sales.empty and COL_SALE_CLOSER in p_sales.columns else []
            all_products = sorted(p_sales[COL_SALE_PRODUCT].dropna().unique().tolist()) if not p_sales.empty and COL_SALE_PRODUCT in p_sales.columns else []
            all_closers = [c for c in all_closers if c.strip()]
            all_products = [p for p in all_products if p.strip()]
            all_sdrs = [s for s in all_sdrs if s.strip()]

            # Deduplicate names that differ only by accents (e.g. Júlia vs Julia)
            def _dedup_names(names):
                seen = {}
                for n in names:
                    key = _strip_accents(n.lower()) if callable(_strip_accents) else n.lower()
                    if key not in seen:
                        # Prefer the canonical (alias-resolved) version
                        canonical = _CLOSER_ALIASES_STRIPPED.get(key) or _SDR_ALIASES_STRIPPED.get(key) or n
                        seen[key] = canonical
                return sorted(seen.values())
            all_closers = _dedup_names(all_closers)
            all_sdrs = _dedup_names(all_sdrs)

            funnel_data = _compute_funnel(p_leads, p_appts, p_sales)
            forecast_data = _compute_forecast_and_metas(kpis, start, end, period=period, year=year, month=month)
            sparklines = _compute_sparklines(leads, appts, sales)

            # Ritmo vs Meta — sinal global para o Hub
            # Sempre compara forecast com meta MENSAL (nao do periodo)
            forecast = forecast_data.get("forecast", {})
            metas_data = forecast_data.get("metas", {})
            meta_fat_total = METAS_SQUAD["faturamento"]  # meta mensal fixa
            forecast_fat = forecast.get("faturamento", 0)
            if meta_fat_total > 0:
                pace_ratio = forecast_fat / meta_fat_total
                if pace_ratio >= 0.95:
                    pace_status = "on_track"      # verde — no trilho
                elif pace_ratio >= 0.75:
                    pace_status = "attention"      # amarelo — atenção
                else:
                    pace_status = "off_track"      # vermelho — perdendo ritmo
            else:
                pace_status = "no_data"

            data = {
                "kpis": kpis,
                "kpi_delta": _compute_delta(kpis, comp_kpis),
                "pace_status": pace_status,
                "pace_ratio": round(pace_ratio * 100, 1) if meta_fat_total > 0 else 0,
                "sparklines": sparklines,
                "daily_trend": _compute_daily_trend(p_leads, p_appts, p_sales, start, end),
                "funnel": funnel_data["steps"],
                "funnel_conversions": funnel_data["conversions"],
                "forecast": forecast_data["forecast"],
                "metas": forecast_data["metas"],
                "meta_diaria": forecast_data["meta_diaria"],
                "negotiation_time": _compute_negotiation_time(p_appts, p_sales),
                "lead_scoring": _compute_lead_scoring(p_leads),
                "closers": _compute_closer_ranking(p_sales, p_appts),
                "sdrs": _compute_sdr_ranking(p_leads, p_appts, p_sales),
                "product_mix": _compute_product_mix(p_sales),
                "top_products": _compute_top_products(p_sales, 3),
                "top_closers_cash": _compute_top_closers_by_cash(p_sales, 3),
                "cac": _compute_cac(ads, p_sales, start, end),
                "attendance": _compute_attendance(attendance, start, end),
                "loss_reasons": _compute_loss_reasons(lost, start, end),
                "payment_methods": _compute_payment_methods(p_sales),
                "last_updated": (datetime.utcnow() - timedelta(hours=3)).strftime("%d/%m/%Y %H:%M"),
                "period_label": f"{start.strftime('%d/%m/%Y')} — {end.strftime('%d/%m/%Y')}",
                "elapsed_days": sum(1 for i in range((min(end, _today_brt()) - start).days + 1) if (start + timedelta(days=i)).weekday() < 5),
                "filters": {
                    "sdrs": all_sdrs,
                    "closers": all_closers,
                    "products": all_products,
                },
                "_v": "5db995a",
            }

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            # Cache: Vercel CDN cacheia por 5 min, stale-while-revalidate por mais 10
            self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("dashboard_data error")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Erro ao processar dados do dashboard"}).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
