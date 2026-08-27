"""Business logic — computes SDR stats from raw DataFrames.

Pure functions: receive data, return results. No I/O.
"""

from datetime import datetime, timedelta
import calendar

import pandas as pd

from api.config import (
    COL_LEAD_DATE,
    COL_LEAD_NAME,
    COL_LEAD_SDR,
    COL_LEAD_SCORE,
    COL_APPOINTMENT_DATE,
    COL_APPOINTMENT_SDR,
    COL_APPOINTMENT_LEAD_NAME,
    COL_SALE_DATE,
    COL_SALE_AMOUNT,
    COL_SALE_LEAD_NAME,
    MQL_SCORES,
    MQL_RATE_TARGET,
    SDR_CONVERSION_ALERT,
    SDR_MQL_RATE_ALERT,
    SDR_ALIASES,
)


# -- Data preparation --------------------------------------------------------

def _normalize_sdr_names(df: pd.DataFrame, sdr_col: str) -> pd.DataFrame:
    if df.empty or sdr_col not in df.columns:
        return df
    df[sdr_col] = df[sdr_col].replace(SDR_ALIASES)
    return df


def _parse_dates(df: pd.DataFrame, date_col: str) -> pd.DataFrame:
    if not df.empty and date_col in df.columns:
        df[date_col] = pd.to_datetime(df[date_col], dayfirst=True, errors="coerce")
    return df


def _add_join_key(df: pd.DataFrame, name_col: str) -> pd.DataFrame:
    if not df.empty and name_col in df.columns:
        df["join_key"] = df[name_col].astype(str).str.lower().str.strip()
    return df


def _add_mql_flag(leads: pd.DataFrame) -> pd.DataFrame:
    if not leads.empty and COL_LEAD_SCORE in leads.columns:
        leads["is_mql"] = leads[COL_LEAD_SCORE].isin(MQL_SCORES)
    return leads


def _parse_currency(sales: pd.DataFrame) -> pd.DataFrame:
    if sales.empty or COL_SALE_AMOUNT not in sales.columns:
        return sales
    sales["amount"] = (
        sales[COL_SALE_AMOUNT]
        .astype(str)
        .str.replace("R$", "", regex=False)
        .str.replace(".", "", regex=False)
        .str.replace(",", ".", regex=False)
    )
    sales["amount"] = pd.to_numeric(sales["amount"], errors="coerce").fillna(0)
    return sales


def prepare_dataframes(
    leads: pd.DataFrame,
    appointments: pd.DataFrame,
    sales: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Clean and enrich raw DataFrames for analysis."""
    leads = _parse_dates(leads, COL_LEAD_DATE)
    leads = _add_join_key(leads, COL_LEAD_NAME)
    leads = _add_mql_flag(leads)
    leads = _normalize_sdr_names(leads, COL_LEAD_SDR)

    appointments = _parse_dates(appointments, COL_APPOINTMENT_DATE)
    appointments = _add_join_key(appointments, COL_APPOINTMENT_LEAD_NAME)
    appointments = _normalize_sdr_names(appointments, COL_APPOINTMENT_SDR)

    sales = _parse_dates(sales, COL_SALE_DATE)
    sales = _add_join_key(sales, COL_SALE_LEAD_NAME)
    sales = _parse_currency(sales)

    return leads, appointments, sales


# -- Filtering ---------------------------------------------------------------

def _filter_by_date_range(df: pd.DataFrame, date_col: str, start, end) -> pd.DataFrame:
    if df.empty or date_col not in df.columns:
        return pd.DataFrame()
    mask = (df[date_col].dt.date >= start) & (df[date_col].dt.date <= end)
    return df[mask]


# -- Stats computation -------------------------------------------------------

def _build_sdr_revenue_map(
    appointments: pd.DataFrame,
    leads: pd.DataFrame,
    sales: pd.DataFrame,
    sdr_names: list[str],
) -> dict[str, float]:
    """Attribute sale revenue to SDRs via lead/appointment cross-reference."""
    appointment_map = {}
    if not appointments.empty and "join_key" in appointments.columns:
        appointment_map = (
            appointments.drop_duplicates("join_key", keep="last")
            .set_index("join_key")[COL_APPOINTMENT_SDR]
            .to_dict()
        )

    lead_map = {}
    if not leads.empty and "join_key" in leads.columns:
        lead_map = (
            leads.drop_duplicates("join_key", keep="last")
            .set_index("join_key")[COL_LEAD_SDR]
            .to_dict()
        )

    revenue = {name: 0.0 for name in sdr_names}

    for _, row in sales.iterrows():
        client_key = row.get("join_key", "")
        value = row.get("amount", 0)
        sdr = appointment_map.get(client_key) or lead_map.get(client_key)
        if not sdr:
            continue
        if sdr not in revenue:
            revenue[sdr] = 0.0
            sdr_names.append(sdr)
        revenue[sdr] += value

    return revenue


def compute_sdr_stats(
    leads: pd.DataFrame,
    appointments: pd.DataFrame,
    sales: pd.DataFrame,
) -> tuple[list[dict], dict]:
    """Compute per-SDR stats and totals for a filtered period.

    Returns:
        (stats_list, totals_dict)
    """
    empty_totals = {
        "leads": 0, "mql": 0, "mql_rate": 0, "appointments": 0,
        "revenue": 0, "conversion_rate": 0, "avg_ticket": 0,
        "sdr_count": 0, "mql_on_target": False,
    }
    if leads.empty and appointments.empty:
        return [], empty_totals

    sdr_names = set()
    if not leads.empty:
        sdr_names |= set(leads[COL_LEAD_SDR].unique())
    if not appointments.empty:
        sdr_names |= set(appointments[COL_APPOINTMENT_SDR].unique())
    sdr_names = [s for s in sdr_names if s and str(s).strip()]

    revenue_map = _build_sdr_revenue_map(appointments, leads, sales, sdr_names)

    stats = []
    totals = {"leads": 0, "mql": 0, "appointments": 0, "revenue": 0.0}

    for name in sdr_names:
        sdr_leads = leads[leads[COL_LEAD_SDR] == name] if not leads.empty else pd.DataFrame()
        sdr_appts = appointments[appointments[COL_APPOINTMENT_SDR] == name] if not appointments.empty else pd.DataFrame()

        lead_count = len(sdr_leads)
        mql_count = int(sdr_leads["is_mql"].sum()) if not sdr_leads.empty and "is_mql" in sdr_leads.columns else 0
        appt_count = len(sdr_appts)
        sdr_revenue = revenue_map.get(name, 0)
        mql_rate = round(mql_count / lead_count, 2) if lead_count > 0 else 0
        conversion = round(appt_count / lead_count, 2) if lead_count > 0 else 0

        stats.append({
            "name": name,
            "leads": lead_count,
            "mql": mql_count,
            "mql_rate": mql_rate,
            "appointments": appt_count,
            "conversion": conversion,
            "revenue": round(sdr_revenue, 2),
            "conversion_alert": conversion < SDR_CONVERSION_ALERT and lead_count > 0,
        })

        totals["leads"] += lead_count
        totals["mql"] += mql_count
        totals["appointments"] += appt_count
        totals["revenue"] += sdr_revenue

    stats.sort(key=lambda x: (x["revenue"], x["appointments"]), reverse=True)

    for rank, sdr in enumerate(stats, 1):
        sdr["rank"] = rank
        sdr["mql_rate_alert"] = sdr["mql_rate"] < SDR_MQL_RATE_ALERT and sdr["leads"] > 0

    totals["revenue"] = round(totals["revenue"], 2)
    totals["mql_rate"] = round(totals["mql"] / totals["leads"], 2) if totals["leads"] > 0 else 0
    totals["mql_on_target"] = totals["mql_rate"] >= MQL_RATE_TARGET
    totals["conversion_rate"] = (
        round(totals["appointments"] / totals["leads"], 2) if totals["leads"] > 0 else 0
    )
    totals["avg_ticket"] = (
        round(totals["revenue"] / totals["appointments"], 2) if totals["appointments"] > 0 else 0
    )
    totals["sdr_count"] = len(stats)

    return stats, totals


# -- Insights ----------------------------------------------------------------

def _build_insights(stats: list[dict], totals: dict) -> list[dict]:
    """Generate actionable insights from computed stats."""
    insights = []

    if not stats:
        return insights

    top = stats[0]
    if top["revenue"] > 0:
        insights.append({
            "type": "positive",
            "text": f"{top['name']} lidera com R$ {top['revenue']:,.2f} em faturamento.",
        })

    alerts = [s for s in stats if s["conversion_alert"]]
    if alerts:
        names = ", ".join(s["name"] for s in alerts[:3])
        insights.append({
            "type": "warning",
            "text": f"Conversao abaixo de 20%: {names}. Verificar qualidade dos leads ou abordagem.",
        })

    mql_alerts = [s for s in stats if s.get("mql_rate_alert")]
    if mql_alerts:
        names = ", ".join(s["name"] for s in mql_alerts[:3])
        insights.append({
            "type": "warning",
            "text": f"Taxa MQL abaixo de 30%: {names}. Revisar criterios de qualificacao.",
        })

    if totals.get("avg_ticket", 0) > 0:
        insights.append({
            "type": "info",
            "text": f"Ticket medio: R$ {totals['avg_ticket']:,.2f} por agendamento convertido.",
        })

    if totals.get("conversion_rate", 0) > 0:
        pct = round(totals["conversion_rate"] * 100)
        insights.append({
            "type": "info",
            "text": f"Funil global: {pct}% dos leads viraram agendamento.",
        })

    return insights


# -- Daily trend -------------------------------------------------------------

def _compute_daily_trend(
    leads: pd.DataFrame,
    appointments: pd.DataFrame,
    start,
    end,
) -> list[dict]:
    """Compute daily lead and appointment counts for a date range."""
    days = []
    current = start
    while current <= end:
        day_leads = 0
        day_appts = 0

        if not leads.empty and COL_LEAD_DATE in leads.columns:
            day_leads = int((leads[COL_LEAD_DATE].dt.date == current).sum())
        if not appointments.empty and COL_APPOINTMENT_DATE in appointments.columns:
            day_appts = int((appointments[COL_APPOINTMENT_DATE].dt.date == current).sum())

        days.append({
            "date": current.strftime("%d/%m"),
            "leads": day_leads,
            "appointments": day_appts,
        })
        current += timedelta(days=1)

    return days


# -- Comparison deltas -------------------------------------------------------

def _compute_deltas(current_totals: dict, previous_totals: dict) -> dict:
    """Compute percentage change between two period totals."""
    deltas = {}
    for key in ("leads", "mql", "appointments", "revenue"):
        cur = current_totals.get(key, 0)
        prev = previous_totals.get(key, 0)
        if prev == 0:
            deltas[key] = 1.0 if cur > 0 else 0.0
        else:
            deltas[key] = round((cur - prev) / prev, 2)
    return deltas


# -- Period definitions ------------------------------------------------------

def _get_periods(today):
    """Return dict of period_key -> (start, end, comparison_start, comparison_end)."""
    yesterday = today - timedelta(days=1)
    day_before = today - timedelta(days=2)

    last_7_start = today - timedelta(days=6)
    prev_7_start = today - timedelta(days=13)
    prev_7_end = today - timedelta(days=7)

    month_start = today.replace(day=1)

    if today.month == 1:
        prev_month_start = today.replace(year=today.year - 1, month=12, day=1)
    else:
        prev_month_start = today.replace(month=today.month - 1, day=1)
    prev_month_end = month_start - timedelta(days=1)

    if prev_month_start.month == 1:
        prev_prev_month_start = prev_month_start.replace(year=prev_month_start.year - 1, month=12, day=1)
    else:
        prev_prev_month_start = prev_month_start.replace(month=prev_month_start.month - 1, day=1)
    prev_prev_month_end = prev_month_start - timedelta(days=1)

    return {
        "today": (today, today, yesterday, yesterday),
        "yesterday": (yesterday, yesterday, day_before, day_before),
        "last_7_days": (last_7_start, today, prev_7_start, prev_7_end),
        "this_month": (month_start, today, prev_month_start, prev_month_end),
        "last_month": (prev_month_start, prev_month_end, prev_prev_month_start, prev_prev_month_end),
    }


def _period_label(key: str, today) -> str:
    """Return a human-readable label for a period key."""
    yesterday = today - timedelta(days=1)
    month_start = today.replace(day=1)

    if today.month == 1:
        prev_month_start = today.replace(year=today.year - 1, month=12, day=1)
    else:
        prev_month_start = today.replace(month=today.month - 1, day=1)

    labels = {
        "today": f"Hoje ({today.strftime('%d/%m')})",
        "yesterday": f"Ontem ({yesterday.strftime('%d/%m')})",
        "last_7_days": "Ultimos 7 dias",
        "this_month": f"{calendar.month_abbr[today.month]}/{today.year}",
        "last_month": f"{calendar.month_abbr[prev_month_start.month]}/{prev_month_start.year}",
    }
    return labels.get(key, key)


# -- Orchestration -----------------------------------------------------------

def _compute_period_data(
    leads: pd.DataFrame,
    appointments: pd.DataFrame,
    sales: pd.DataFrame,
    start,
    end,
    comp_start,
    comp_end,
) -> dict:
    """Compute full stats, insights, trend, and deltas for one period."""
    p_leads = _filter_by_date_range(leads, COL_LEAD_DATE, start, end)
    p_appts = _filter_by_date_range(appointments, COL_APPOINTMENT_DATE, start, end)
    p_sales = _filter_by_date_range(sales, COL_SALE_DATE, start, end)

    stats, totals = compute_sdr_stats(p_leads, p_appts, p_sales)
    insights = _build_insights(stats, totals)
    trend = _compute_daily_trend(p_leads, p_appts, start, end)

    # Comparison period
    c_leads = _filter_by_date_range(leads, COL_LEAD_DATE, comp_start, comp_end)
    c_appts = _filter_by_date_range(appointments, COL_APPOINTMENT_DATE, comp_start, comp_end)
    c_sales = _filter_by_date_range(sales, COL_SALE_DATE, comp_start, comp_end)
    _, comp_totals = compute_sdr_stats(c_leads, c_appts, c_sales)

    delta = _compute_deltas(totals, comp_totals)

    return {
        "stats": stats,
        "totals": totals,
        "insights": insights,
        "trend": trend,
        "delta": delta,
    }


def build_dashboard_data(
    leads: pd.DataFrame,
    appointments: pd.DataFrame,
    sales: pd.DataFrame,
) -> dict:
    """Main entry point: prepare data, compute all period stats, return JSON-ready dict."""
    leads, appointments, sales = prepare_dataframes(leads, appointments, sales)
    today = datetime.now().date()

    periods_def = _get_periods(today)
    periods = {}
    all_sdr_names = set()

    for key, (start, end, comp_start, comp_end) in periods_def.items():
        period_data = _compute_period_data(
            leads, appointments, sales, start, end, comp_start, comp_end,
        )
        periods[key] = period_data
        for s in period_data["stats"]:
            all_sdr_names.add(s["name"])

    labels = {key: _period_label(key, today) for key in periods_def}

    return {
        "periods": periods,
        "sdr_names": sorted(all_sdr_names),
        "labels": labels,
        "mql_target": MQL_RATE_TARGET,
        "today": today.strftime("%d/%m/%Y"),
    }
