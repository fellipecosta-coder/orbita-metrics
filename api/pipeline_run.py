"""Pipeline Runner — orquestrador cron (substitui Celery).

Triggered a cada 15 min pelo Vercel Cron.
1. Extract: busca todos os dados uma vez
2. Transform: pre-computa todas as metricas
3. Store: persiste no cache para leitura instantanea

GET /api/pipeline_run
GET /api/pipeline_run?force=true (ignora cache)
"""

import json
import sys
import os
import time
import logging
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs

# Add project root to path for pipeline imports
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

logger = logging.getLogger(__name__)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        start_time = time.time()
        try:
            # Verify cron secret for authenticated access
            auth = self.headers.get("Authorization", "")
            qs = parse_qs(urlparse(self.path).query)
            force = qs.get("force", ["false"])[0] == "true"
            cron_secret = os.environ.get("CRON_SECRET", "")
            if cron_secret and auth != f"Bearer {cron_secret}":
                self._respond(401, {"error": "Unauthorized"})
                return

            from pipeline import store, extract, config

            # Check if we need to run
            meta = store.get_meta()
            if not force and meta.get("status") == "success":
                last_run = meta.get("timestamp", 0)
                age = time.time() - last_run
                if age < 300:  # 5 min
                    self._respond(200, {
                        "status": "skipped",
                        "reason": f"last run {int(age)}s ago",
                        "last_run": meta,
                    })
                    return

            # 1. EXTRACT
            logger.info("Pipeline: extracting...")
            raw = extract.fetch_all()

            # 2. TRANSFORM — importar as funcoes do dashboard_data existente
            # (reutiliza a logica ja testada, sem duplicar)
            from api.dashboard_data import (
                _prepare as _old_prepare,
                _get_date_range, _filter,
                _compute_kpis, _compute_delta, _compute_daily_trend,
                _compute_funnel, _compute_forecast_and_metas,
                _compute_negotiation_time, _compute_lead_scoring,
                _compute_closer_ranking, _compute_sdr_ranking,
                _compute_product_mix, _compute_top_products,
                _compute_top_closers_by_cash, _compute_cac,
                _compute_attendance, _compute_loss_reasons,
                _compute_payment_methods, _compute_sparklines,
                _today_brt,
                COL_LEAD_DATE, COL_APPT_DATE, COL_SALE_DATE, COL_LEAD_SDR,
                COL_APPT_SDR, COL_SALE_CLOSER, COL_SALE_PRODUCT,
                METAS_SQUAD as _METAS_SQUAD,
            )

            today = _today_brt()
            year = today.year
            month = today.month

            # Prepare data (reusa _prepare do dashboard_data)
            leads = raw.leads.copy()
            appts = raw.appointments.copy()
            sales = raw.sales.copy()
            ads = raw.ads.copy()
            attendance = raw.attendance.copy()
            lost = raw.lost.copy()

            # Apply _prepare for full normalization (SDR, closer aliases, date parsing)
            # extract does partial normalization, _prepare ensures consistency with dashboard_data
            leads, appts, sales, ads, attendance, lost = _old_prepare(
                leads, appts, sales, ads, attendance, lost
            )

            # 3. COMPUTE para cada periodo
            periods = ["month", "this_week", "today"]
            computed = {}

            for period in periods:
                start, end, cs, ce = _get_date_range(period, year, None, month, None)

                p_leads = _filter(leads, COL_LEAD_DATE, start, end) if not leads.empty and COL_LEAD_DATE in leads.columns else leads
                p_appts = _filter(appts, COL_APPT_DATE, start, end) if not appts.empty and COL_APPT_DATE in appts.columns else appts
                p_sales = _filter(sales, COL_SALE_DATE, start, end) if not sales.empty and COL_SALE_DATE in sales.columns else sales

                c_leads = _filter(leads, COL_LEAD_DATE, cs, ce) if not leads.empty and COL_LEAD_DATE in leads.columns else leads[:0]
                c_appts = _filter(appts, COL_APPT_DATE, cs, ce) if not appts.empty and COL_APPT_DATE in appts.columns else appts[:0]
                c_sales = _filter(sales, COL_SALE_DATE, cs, ce) if not sales.empty and COL_SALE_DATE in sales.columns else sales[:0]

                kpis = _compute_kpis(p_leads, p_appts, p_sales)
                comp_kpis = _compute_kpis(c_leads, c_appts, c_sales)
                funnel_data = _compute_funnel(p_leads, p_appts, p_sales)
                forecast_data = _compute_forecast_and_metas(kpis, start, end, period=period, year=year, month=month)

                data = {
                    "kpis": kpis,
                    "kpi_delta": _compute_delta(kpis, comp_kpis),
                    "daily_trend": _compute_daily_trend(p_leads, p_appts, p_sales, start, end),
                    "funnel": funnel_data["steps"],
                    "funnel_conversions": funnel_data["conversions"],
                    "forecast": forecast_data.get("forecast", {}),
                    "metas": forecast_data.get("metas", {}),
                    "meta_diaria": forecast_data.get("meta_diaria", {}),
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
                    "sparklines": _compute_sparklines(leads, appts, sales),
                    "period_label": f"{start.strftime('%d/%m/%Y')} — {end.strftime('%d/%m/%Y')}",
                }

                # Pace status
                forecast_fat = data["forecast"].get("faturamento", 0)
                meta_fat = _METAS_SQUAD["faturamento"]
                if meta_fat > 0:
                    pace_ratio = forecast_fat / meta_fat
                    data["pace_status"] = "on_track" if pace_ratio >= 0.95 else "attention" if pace_ratio >= 0.75 else "off_track"
                    data["pace_ratio"] = round(pace_ratio * 100, 1)
                else:
                    data["pace_status"] = "no_data"
                    data["pace_ratio"] = 0

                data["last_updated"] = (datetime.utcnow() - timedelta(hours=3)).strftime("%d/%m/%Y %H:%M")
                data["elapsed_days"] = sum(
                    1 for i in range((min(end, today) - start).days + 1)
                    if (start + timedelta(days=i)).weekday() < 5
                )

                # Filter options — use period-filtered data (not full dataset)
                all_sdrs = sorted(p_leads[COL_LEAD_SDR].dropna().unique().tolist()) if not p_leads.empty and COL_LEAD_SDR in p_leads.columns else []
                all_closers = sorted(p_sales[COL_SALE_CLOSER].dropna().unique().tolist()) if not p_sales.empty and COL_SALE_CLOSER in p_sales.columns else []
                all_products = sorted(p_sales[COL_SALE_PRODUCT].dropna().unique().tolist()) if not p_sales.empty and COL_SALE_PRODUCT in p_sales.columns else []
                data["filters"] = {
                    "sdrs": [s for s in all_sdrs if s.strip()],
                    "closers": [c for c in all_closers if c.strip()],
                    "products": [p for p in all_products if p.strip()],
                }

                key = f"dashboard/{period}/{year}-{month:02d}"
                store.write(key, data)
                computed[key] = len(json.dumps(data))

            # 4. ML Insights
            try:
                from api.ml_insights import _revenue_forecast, _compute_lead_scoring as _ml_lead
                ml_data = {
                    "revenue_forecast": _revenue_forecast(sales.copy()),
                    "period": f"{year}-{month:02d}",
                }
                store.write(f"ml/{year}-{month:02d}", ml_data)
                computed[f"ml/{year}-{month:02d}"] = len(json.dumps(ml_data, default=str))
            except Exception as e:
                logger.warning(f"ML failed: {e}")

            duration = round(time.time() - start_time, 1)

            # Write meta
            store.write_meta({
                "status": "success",
                "timestamp": time.time(),
                "duration_seconds": duration,
                "blobs": computed,
                "fetched_at": raw.fetched_at.isoformat(),
            })

            self._respond(200, {
                "status": "success",
                "duration_seconds": duration,
                "blobs_written": len(computed),
                "blobs": computed,
            })

        except Exception as exc:
            duration = round(time.time() - start_time, 1)
            logger.exception("Pipeline failed")
            store.write_meta({
                "status": "error",
                "timestamp": time.time(),
                "duration_seconds": duration,
                "error": str(exc),
            })
            self._respond(500, {"status": "error", "error": str(exc), "duration": duration})

    def _respond(self, status, data):
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False, default=str).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
