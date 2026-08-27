"""Extract — busca TODOS os dados uma unica vez.

Uma unica auth no Google Sheets, uma unica auth no Zoho.
Retorna um RawData com todos os DataFrames prontos.

Inspirado no padrao de Dependency Injection do FastAPI.
"""

import json
import os
import logging
from dataclasses import dataclass, field
from datetime import datetime

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

from pipeline.config import (
    SPREADSHEET_NAME, SHEET_NAMES, COL, SDR_ALIASES, CLOSER_ALIASES,
    PRODUCT_CANONICAL, MQL_SCORES, today_brt,
)

logger = logging.getLogger(__name__)

SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]


@dataclass
class RawData:
    """Container com todos os dados brutos ja parseados."""
    leads: pd.DataFrame = field(default_factory=pd.DataFrame)
    appointments: pd.DataFrame = field(default_factory=pd.DataFrame)
    sales: pd.DataFrame = field(default_factory=pd.DataFrame)
    ads: pd.DataFrame = field(default_factory=pd.DataFrame)
    attendance: pd.DataFrame = field(default_factory=pd.DataFrame)
    lost: pd.DataFrame = field(default_factory=pd.DataFrame)
    disqualified: pd.DataFrame = field(default_factory=pd.DataFrame)
    umbler_history: pd.DataFrame = field(default_factory=pd.DataFrame)
    fetched_at: datetime = field(default_factory=datetime.utcnow)


def _get_sheets_client():
    raw = os.environ.get("GOOGLE_CREDENTIALS", "")
    if not raw:
        raise RuntimeError("GOOGLE_CREDENTIALS not set")
    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(raw), SCOPES)
    return gspread.authorize(creds)


def _ws_to_df(spreadsheet, name: str) -> pd.DataFrame:
    try:
        vals = spreadsheet.worksheet(name).get_all_values()
    except Exception:
        return pd.DataFrame()
    if not vals:
        return pd.DataFrame()
    return pd.DataFrame(vals[1:], columns=vals[0])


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
    return "".join(c for c in _uc.normalize("NFD", s) if _uc.category(c) != "Mn")

_SDR_STRIPPED = {_strip_accents(k): v for k, v in SDR_ALIASES.items()}
_CLOSER_STRIPPED = {_strip_accents(k): v for k, v in CLOSER_ALIASES.items()}


def _normalize_sdr(df, col):
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    keys = original.str.lower().apply(_strip_accents)
    df[col] = keys.map(_SDR_STRIPPED).fillna(original)
    return df


def _normalize_closer(df, col):
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    keys = original.str.lower().apply(_strip_accents)
    df[col] = keys.map(_CLOSER_STRIPPED).fillna(original)
    return df


def _normalize_product(df, col):
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    lowered = original.str.lower()
    df[col] = lowered.map(PRODUCT_CANONICAL).fillna(original)
    return df


def fetch_all() -> RawData:
    """Busca TODOS os dados de TODAS as fontes em um unico pass.

    1 auth Google Sheets → 8 worksheets
    Zero chamadas extras (Zoho/Umbler ficam no pipeline_run se necessario)
    """
    logger.info("Extract: fetching all sheets...")
    client = _get_sheets_client()
    ss = client.open(SPREADSHEET_NAME)

    raw = RawData()

    # Fetch all worksheets
    raw.leads = _ws_to_df(ss, SHEET_NAMES["leads"])
    raw.appointments = _ws_to_df(ss, SHEET_NAMES["appointments"])
    raw.sales = _ws_to_df(ss, SHEET_NAMES["sales"])
    raw.ads = _ws_to_df(ss, SHEET_NAMES["ads"])
    raw.attendance = _ws_to_df(ss, SHEET_NAMES["attendance"])
    raw.lost = _ws_to_df(ss, SHEET_NAMES["lost"])
    raw.disqualified = _ws_to_df(ss, SHEET_NAMES["disqualified"])
    raw.umbler_history = _ws_to_df(ss, SHEET_NAMES["umbler"])
    raw.fetched_at = datetime.utcnow()

    logger.info(f"Extract: done. Leads={len(raw.leads)}, Sales={len(raw.sales)}, Ads={len(raw.ads)}")

    # ── Parse & normalize ───────────────────────────────────────────
    # Leads
    if not raw.leads.empty:
        raw.leads[COL["lead_date"]] = pd.to_datetime(raw.leads[COL["lead_date"]], dayfirst=True, errors="coerce")
        raw.leads = _normalize_sdr(raw.leads, COL["lead_sdr"])
        if COL["lead_score"] in raw.leads.columns:
            raw.leads["is_mql"] = raw.leads[COL["lead_score"]].isin(MQL_SCORES)

    # Appointments
    if not raw.appointments.empty:
        raw.appointments[COL["appt_date"]] = pd.to_datetime(raw.appointments[COL["appt_date"]], dayfirst=True, errors="coerce")
        raw.appointments = _normalize_sdr(raw.appointments, COL["appt_sdr"])
        raw.appointments = _normalize_closer(raw.appointments, COL["appt_closer"])

    # Sales
    if not raw.sales.empty:
        raw.sales[COL["sale_date"]] = pd.to_datetime(raw.sales[COL["sale_date"]], dayfirst=True, errors="coerce")
        raw.sales = _normalize_product(raw.sales, COL["sale_product"])
        raw.sales = _normalize_closer(raw.sales, COL["sale_closer"])
        if COL["sale_amount"] in raw.sales.columns:
            raw.sales["amount"] = raw.sales[COL["sale_amount"]].apply(_parse_currency)
        else:
            raw.sales["amount"] = 0.0
        if COL["sale_cash"] in raw.sales.columns:
            raw.sales["cash"] = raw.sales[COL["sale_cash"]].astype(str).apply(_parse_currency)
        else:
            raw.sales["cash"] = 0.0

    # Ads
    if not raw.ads.empty and COL["ads_date"] in raw.ads.columns:
        raw.ads[COL["ads_date"]] = pd.to_datetime(
            raw.ads[COL["ads_date"]].astype(str).str.replace("-", "/"),
            dayfirst=True, errors="coerce"
        )
    if not raw.ads.empty and COL["ads_spend"] in raw.ads.columns:
        raw.ads["spend"] = raw.ads[COL["ads_spend"]].astype(str).apply(_parse_currency)

    # Attendance
    if not raw.attendance.empty and COL["att_date"] in raw.attendance.columns:
        raw.attendance[COL["att_date"]] = pd.to_datetime(raw.attendance[COL["att_date"]], dayfirst=True, errors="coerce")

    # Lost
    if not raw.lost.empty and COL["lost_date"] in raw.lost.columns:
        raw.lost[COL["lost_date"]] = pd.to_datetime(
            raw.lost[COL["lost_date"]].astype(str).str.strip(),
            dayfirst=True, errors="coerce"
        )

    return raw
