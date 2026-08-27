"""Monte Carlo Intelligence Engine — probabilistic goal analysis.

Runs N simulations of remaining business days, sampling from historical
daily performance distributions.  Returns:

  - Probability of hitting each meta (faturamento, vendas, agendamentos, leads)
  - Percentile bands (P10, P25, P50, P75, P90)
  - Risk matrix per KPI
  - Workflow bottleneck analysis (weakest funnel stage)
  - Macro health score
  - Weekly momentum detection
"""

import json
import os
import logging
import math
import random
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs

import numpy as np
import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

logger = logging.getLogger(__name__)

# ── Config ─────────────────────────────────────────────────────────────

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]

MQL_SCORES = ("Qualificado", "Muito Qualificado")

METAS = {
    "faturamento": 2_606_050,
    "vendas": 100,
    "agendamentos": 323,
    "leads": 2_810,
    "mqls": 927,
}

N_SIMULATIONS = 5000   # 5k sims — fast enough for serverless, statistically robust

# ── Helpers ─────────────────────────────────────────────────────────────

def _today_brt():
    return (datetime.utcnow() - timedelta(hours=3)).date()

def _count_biz_days(start, end):
    count = 0
    d = start
    while d <= end:
        if d.weekday() < 5:
            count += 1
        d += timedelta(days=1)
    return count

def _month_biz_days(year, month):
    from calendar import monthrange
    _, last = monthrange(year, month)
    start = datetime(year, month, 1).date()
    end = datetime(year, month, last).date()
    return _count_biz_days(start, end)

def _get_sheets():
    raw = os.environ.get("GOOGLE_CREDENTIALS", "")
    if not raw:
        raise RuntimeError("GOOGLE_CREDENTIALS not set")
    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(raw), SCOPES)
    client = gspread.authorize(creds)
    return client.open(SPREADSHEET_NAME)

def _parse_currency(s):
    if pd.isna(s) or s == "":
        return 0.0
    s = str(s).replace("R$", "").replace(".", "").replace(",", ".").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


# ── In-memory cache ────────────────────────────────────────────────────
# Intelligence data is expensive (4 sheets + Monte Carlo simulation).
# Cache for 5 minutes to avoid Google Sheets rate limits and reduce latency.

import time as _time

_CACHE_TTL = 300  # 5 minutes
_cache = {
    "key": None,       # "year-month"
    "data": None,      # full response dict
    "timestamp": 0,    # epoch seconds
}


# ── Data Extraction ────────────────────────────────────────────────────

def _extract_daily_series(ss, year, month):
    """Extract daily aggregated series for the given month.

    Returns:
        (daily_series, month_totals)
        - daily_series: dict date→metrics for BUSINESS DAYS only (for MC sampling)
        - month_totals: dict of metric totals for ALL days in the period (matches dashboard KPIs)

    The distinction matters: Monte Carlo samples from business-day distributions,
    but current_totals must include weekend activity to match dashboard_data.py.
    """
    start = datetime(year, month, 1).date()
    today = _today_brt()
    if year == today.year and month == today.month:
        end = today
    else:
        from calendar import monthrange
        _, last = monthrange(year, month)
        end = datetime(year, month, last).date()

    def _safe_worksheet(name):
        try:
            raw = ss.worksheet(name).get_all_values()
            return pd.DataFrame(raw[1:], columns=raw[0]) if len(raw) > 1 else pd.DataFrame()
        except Exception:
            logger.warning(f"Worksheet '{name}' not found or unreadable")
            return pd.DataFrame()

    # ── Leads
    leads_df = _safe_worksheet("Leads")
    if not leads_df.empty and "Data" in leads_df.columns:
        leads_df["_date"] = pd.to_datetime(leads_df["Data"], dayfirst=True, errors="coerce")
        leads_df = leads_df.dropna(subset=["_date"])
        leads_df["_d"] = leads_df["_date"].dt.date
        if "Score Lead" in leads_df.columns:
            leads_df["_is_mql"] = leads_df["Score Lead"].isin(MQL_SCORES)
        else:
            leads_df["_is_mql"] = False

    # ── Agendamentos
    appt_df = _safe_worksheet("Agendamentos")
    if not appt_df.empty and "Data do agendamento" in appt_df.columns:
        appt_df["_date"] = pd.to_datetime(appt_df["Data do agendamento"], dayfirst=True, errors="coerce")
        appt_df = appt_df.dropna(subset=["_date"])
        appt_df["_d"] = appt_df["_date"].dt.date

    # ── Vendas
    sales_df = _safe_worksheet("Vendas")
    if not sales_df.empty and "Data de Fechamento" in sales_df.columns:
        sales_df["_date"] = pd.to_datetime(sales_df["Data de Fechamento"], dayfirst=True, errors="coerce")
        sales_df = sales_df.dropna(subset=["_date"])
        sales_df["_d"] = sales_df["_date"].dt.date
        if "Montante" in sales_df.columns:
            sales_df["_amount"] = sales_df["Montante"].apply(_parse_currency)
        else:
            sales_df["_amount"] = 0.0

    # ── Perdidos
    lost_df = _safe_worksheet("Perdidos")
    if not lost_df.empty and "Data" in lost_df.columns:
        lost_df["_date"] = pd.to_datetime(lost_df["Data"].astype(str).str.strip(), dayfirst=True, errors="coerce")
        lost_df = lost_df.dropna(subset=["_date"])
        lost_df["_d"] = lost_df["_date"].dt.date

    # ── Build daily series (only business days — for Monte Carlo sampling)
    daily = {}
    d = start
    while d <= end:
        if d.weekday() < 5:  # Mon-Fri only
            day_leads = leads_df[leads_df["_d"] == d] if not leads_df.empty else pd.DataFrame()
            day_appts = appt_df[appt_df["_d"] == d] if not appt_df.empty else pd.DataFrame()
            day_sales = sales_df[sales_df["_d"] == d] if not sales_df.empty else pd.DataFrame()
            day_lost = lost_df[lost_df["_d"] == d] if not lost_df.empty else pd.DataFrame()

            daily[d] = {
                "leads": len(day_leads),
                "mqls": int(day_leads["_is_mql"].sum()) if not day_leads.empty and "_is_mql" in day_leads.columns else 0,
                "agendamentos": len(day_appts),
                "vendas": len(day_sales),
                "faturamento": float(day_sales["_amount"].sum()) if not day_sales.empty else 0.0,
                "perdidos": len(day_lost),
            }
        d += timedelta(days=1)

    # ── Month totals from ALL days (including weekends) — matches dashboard_data.py
    period_leads = leads_df[(leads_df["_d"] >= start) & (leads_df["_d"] <= end)] if not leads_df.empty else pd.DataFrame()
    period_appts = appt_df[(appt_df["_d"] >= start) & (appt_df["_d"] <= end)] if not appt_df.empty else pd.DataFrame()
    period_sales = sales_df[(sales_df["_d"] >= start) & (sales_df["_d"] <= end)] if not sales_df.empty else pd.DataFrame()

    month_totals = {
        "leads": len(period_leads),
        "mqls": int(period_leads["_is_mql"].sum()) if not period_leads.empty and "_is_mql" in period_leads.columns else 0,
        "agendamentos": len(period_appts),
        "vendas": len(period_sales),
        "faturamento": float(period_sales["_amount"].sum()) if not period_sales.empty else 0.0,
    }

    return daily, month_totals

# ── Monte Carlo Engine ─────────────────────────────────────────────────

def _run_monte_carlo(daily_series, remaining_biz_days, current_totals):
    """Run N_SIMULATIONS Monte Carlo paths for each KPI.

    Sampling strategy: bootstrap from observed daily values.
    For each simulation, sample `remaining_biz_days` random days
    from the historical distribution, sum them, add to current total.

    Returns per-KPI: percentiles, probability of hitting meta, distribution stats.
    """
    metrics = ["faturamento", "vendas", "agendamentos", "leads", "mqls"]
    results = {}

    for metric in metrics:
        observed = [v[metric] for v in daily_series.values()]
        if not observed or all(x == 0 for x in observed):
            results[metric] = {
                "current": current_totals.get(metric, 0),
                "meta": METAS.get(metric, 0),
                "pct_meta": 0,
                "prob_hit_meta": 0,
                "percentiles": {"p10": 0, "p25": 0, "p50": 0, "p75": 0, "p90": 0},
                "simulated_mean": 0,
                "simulated_std": 0,
                "risk_level": "critico",
                "remaining_daily_needed": 0,
            }
            continue

        observed_arr = np.array(observed, dtype=np.float64)
        current = current_totals.get(metric, 0)
        meta = METAS.get(metric, 0)
        gap = max(meta - current, 0)

        if remaining_biz_days <= 0:
            # Month is over — deterministic
            prob = 100.0 if current >= meta else 0.0
            results[metric] = {
                "current": round(current, 2),
                "meta": meta,
                "pct_meta": round((current / meta * 100) if meta > 0 else 0, 1),
                "prob_hit_meta": prob,
                "percentiles": {"p10": current, "p25": current, "p50": current, "p75": current, "p90": current},
                "simulated_mean": round(current, 2),
                "simulated_std": 0,
                "risk_level": "atingido" if current >= meta else "nao_atingido",
                "remaining_daily_needed": 0,
            }
            continue

        # Bootstrap simulation — sample remaining days from observed distribution
        sim_totals = np.empty(N_SIMULATIONS, dtype=np.float64)
        for i in range(N_SIMULATIONS):
            sampled_days = np.random.choice(observed_arr, size=remaining_biz_days, replace=True)
            sim_totals[i] = current + sampled_days.sum()

        # Stats
        p10, p25, p50, p75, p90 = np.percentile(sim_totals, [10, 25, 50, 75, 90])
        prob_hit = float(np.mean(sim_totals >= meta) * 100)
        sim_mean = float(np.mean(sim_totals))
        sim_std = float(np.std(sim_totals))

        # Risk classification
        if prob_hit >= 80:
            risk = "baixo"
        elif prob_hit >= 50:
            risk = "moderado"
        elif prob_hit >= 20:
            risk = "alto"
        else:
            risk = "critico"

        daily_needed = round(gap / remaining_biz_days, 2) if remaining_biz_days > 0 else 0

        results[metric] = {
            "current": round(current, 2),
            "meta": meta,
            "pct_meta": round((current / meta * 100) if meta > 0 else 0, 1),
            "prob_hit_meta": round(prob_hit, 1),
            "percentiles": {
                "p10": round(float(p10), 2),
                "p25": round(float(p25), 2),
                "p50": round(float(p50), 2),
                "p75": round(float(p75), 2),
                "p90": round(float(p90), 2),
            },
            "simulated_mean": round(sim_mean, 2),
            "simulated_std": round(sim_std, 2),
            "risk_level": risk,
            "remaining_daily_needed": daily_needed,
        }

    return results

# ── Workflow Bottleneck Analysis ───────────────────────────────────────

def _analyze_workflow(daily_series, current_totals):
    """Detect where the funnel is weakest relative to meta pace."""
    stages = [
        ("leads", "Captação de Leads"),
        ("mqls", "Qualificação (MQL)"),
        ("agendamentos", "Agendamento"),
        ("vendas", "Fechamento"),
        ("faturamento", "Faturamento"),
    ]
    bottlenecks = []
    for key, label in stages:
        meta = METAS.get(key, 0)
        current = current_totals.get(key, 0)
        pct = (current / meta * 100) if meta > 0 else 0
        bottlenecks.append({
            "stage": label,
            "key": key,
            "current": round(current, 2),
            "meta": meta,
            "pct_meta": round(pct, 1),
        })

    # Sort by worst performing (lowest % of meta)
    bottlenecks.sort(key=lambda x: x["pct_meta"])
    weakest = bottlenecks[0] if bottlenecks else None

    # Conversion rates between stages
    conversions = []
    funnel_order = ["leads", "mqls", "agendamentos", "vendas"]
    for i in range(len(funnel_order) - 1):
        from_key = funnel_order[i]
        to_key = funnel_order[i + 1]
        from_val = current_totals.get(from_key, 0)
        to_val = current_totals.get(to_key, 0)
        rate = round((to_val / from_val * 100) if from_val > 0 else 0, 1)
        conversions.append({
            "from": from_key,
            "to": to_key,
            "rate": rate,
            "label": f"{from_key.title()} → {to_key.title()}",
        })

    # Find weakest conversion
    weakest_conv = min(conversions, key=lambda c: c["rate"]) if conversions else None

    return {
        "stages": bottlenecks,
        "weakest_stage": weakest,
        "conversions": conversions,
        "weakest_conversion": weakest_conv,
    }

# ── Weekly Momentum ────────────────────────────────────────────────────

def _weekly_momentum(daily_series):
    """Group daily data into weeks and detect acceleration/deceleration."""
    if not daily_series:
        return {"weeks": [], "trend": "sem_dados"}

    sorted_days = sorted(daily_series.keys())
    weeks = []
    current_week = []
    week_start = sorted_days[0]

    for d in sorted_days:
        if (d - week_start).days >= 7 and current_week:
            weeks.append(current_week)
            current_week = []
            week_start = d
        current_week.append(daily_series[d])

    if current_week:
        weeks.append(current_week)

    week_summaries = []
    for i, w in enumerate(weeks):
        summary = {
            "week": i + 1,
            "label": f"S{i + 1}",
            "days": len(w),
            "leads": sum(d["leads"] for d in w),
            "mqls": sum(d["mqls"] for d in w),
            "agendamentos": sum(d["agendamentos"] for d in w),
            "vendas": sum(d["vendas"] for d in w),
            "faturamento": round(sum(d["faturamento"] for d in w), 2),
            "perdidos": sum(d["perdidos"] for d in w),
        }
        week_summaries.append(summary)

    # Momentum: compare last 2 complete weeks
    complete_weeks = [w for w in week_summaries if w["days"] >= 4]
    if len(complete_weeks) >= 2:
        prev = complete_weeks[-2]
        curr = complete_weeks[-1]
        fat_delta = ((curr["faturamento"] - prev["faturamento"]) / prev["faturamento"] * 100) if prev["faturamento"] > 0 else 0
        vendas_delta = ((curr["vendas"] - prev["vendas"]) / prev["vendas"] * 100) if prev["vendas"] > 0 else 0
        avg_delta = (fat_delta + vendas_delta) / 2
        trend = "acelerando" if avg_delta > 10 else "desacelerando" if avg_delta < -10 else "estavel"
    else:
        trend = "dados_insuficientes"

    return {"weeks": week_summaries, "trend": trend}

# ── Macro Health Score ─────────────────────────────────────────────────

def _health_score(mc_results):
    """Compute a 0-100 macro health score based on Monte Carlo probabilities."""
    weights = {
        "faturamento": 0.35,
        "vendas": 0.25,
        "agendamentos": 0.20,
        "leads": 0.10,
        "mqls": 0.10,
    }
    score = 0
    for metric, weight in weights.items():
        prob = mc_results.get(metric, {}).get("prob_hit_meta", 0)
        score += prob * weight

    return round(score, 1)

# ── Anomaly Detection ──────────────────────────────────────────────────

def _detect_anomalies(daily_series):
    """Statistical anomaly detection using z-scores."""
    if len(daily_series) < 5:
        return []

    metrics = ["faturamento", "vendas", "leads", "agendamentos"]
    anomalies = []

    for metric in metrics:
        values = [v[metric] for v in daily_series.values()]
        arr = np.array(values, dtype=np.float64)
        mean = np.mean(arr)
        std = np.std(arr)
        if std == 0:
            continue

        for d, v in daily_series.items():
            z = (v[metric] - mean) / std
            if abs(z) > 2.0:
                anomalies.append({
                    "date": d.strftime("%d/%m"),
                    "metric": metric,
                    "value": round(v[metric], 2),
                    "z_score": round(z, 2),
                    "type": "pico" if z > 0 else "queda",
                    "severity": "alto" if abs(z) > 3 else "moderado",
                })

    anomalies.sort(key=lambda a: abs(a["z_score"]), reverse=True)
    return anomalies[:15]

# ── Risk Correlation ───────────────────────────────────────────────────

def _risk_correlations(daily_series):
    """Compute correlations between metrics to find leading indicators."""
    if len(daily_series) < 7:
        return []

    sorted_days = sorted(daily_series.keys())
    metrics = ["leads", "mqls", "agendamentos", "vendas", "faturamento"]
    arrays = {}
    for m in metrics:
        arrays[m] = np.array([daily_series[d][m] for d in sorted_days], dtype=np.float64)

    correlations = []
    pairs = [
        ("leads", "agendamentos", "Leads → Agendamentos"),
        ("leads", "vendas", "Leads → Vendas"),
        ("agendamentos", "vendas", "Agendamentos → Vendas"),
        ("vendas", "faturamento", "Vendas → Faturamento"),
        ("mqls", "agendamentos", "MQLs → Agendamentos"),
    ]

    for m1, m2, label in pairs:
        a1, a2 = arrays[m1], arrays[m2]
        if np.std(a1) == 0 or np.std(a2) == 0:
            continue
        corr = float(np.corrcoef(a1, a2)[0, 1])
        correlations.append({
            "pair": label,
            "from": m1,
            "to": m2,
            "correlation": round(corr, 3),
            "strength": "forte" if abs(corr) > 0.7 else "moderada" if abs(corr) > 0.4 else "fraca",
        })

    correlations.sort(key=lambda c: abs(c["correlation"]), reverse=True)
    return correlations

# ── Handler ─────────────────────────────────────────────────────────────

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            today = _today_brt()
            year = int(qs.get("year", [today.year])[0])
            month = int(qs.get("month", [today.month])[0])

            # Check cache first
            cache_key = f"{year}-{month}"
            now_ts = _time.time()
            if _cache["key"] == cache_key and _cache["data"] and (now_ts - _cache["timestamp"]) < _CACHE_TTL:
                self._json(200, _cache["data"])
                return

            ss = _get_sheets()
            daily_series, month_totals = _extract_daily_series(ss, year, month)

            if not daily_series:
                self._json(200, {"available": False, "reason": "no_data"})
                return

            # Current totals — use month_totals (all days) to match dashboard KPIs
            current = month_totals

            # Remaining business days
            total_biz = _month_biz_days(year, month)
            elapsed_biz = len(daily_series)
            remaining_biz = max(total_biz - elapsed_biz, 0)

            # Run all analyses
            mc = _run_monte_carlo(daily_series, remaining_biz, current)
            workflow = _analyze_workflow(daily_series, current)
            momentum = _weekly_momentum(daily_series)
            health = _health_score(mc)
            anomalies = _detect_anomalies(daily_series)
            correlations = _risk_correlations(daily_series)

            # Assemble response
            result = {
                "available": True,
                "period": {"year": year, "month": month},
                "business_days": {
                    "total": total_biz,
                    "elapsed": elapsed_biz,
                    "remaining": remaining_biz,
                },
                "simulations": N_SIMULATIONS,
                "monte_carlo": mc,
                "health_score": health,
                "workflow": workflow,
                "momentum": momentum,
                "anomalies": anomalies,
                "correlations": correlations,
                "generated_at": datetime.utcnow().isoformat() + "Z",
            }

            # Store in cache
            _cache["key"] = cache_key
            _cache["data"] = result
            _cache["timestamp"] = _time.time()

            self._json(200, result)

        except Exception as e:
            logger.exception("intelligence_data error")
            self._json(500, {"error": "Erro ao processar dados de inteligencia"})

    def _json(self, code, data):
        body = json.dumps(data, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "s-maxage=300, stale-while-revalidate=60")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
