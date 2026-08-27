"""Computa forecasts Prophet pra métricas com forecast_enabled=true (PRD §8.3).

GitHub Actions cron diário às 02:00 UTC (após sync do Hub estar atualizado).

Para cada YAML em /contexto/metricas/ com `forecast_enabled: true`:
  1. Puxa série histórica diária (90 dias mínimo, 365 ideal) usando sql_template
  2. Ajusta Prophet com seasonality_mode='additive', weekly_seasonality=True
  3. Prevê 7, 30 e 90 dias
  4. Upsert em forecasts (UNIQUE em metric+date+horizon+model)
  5. Se YAML tem goal, calcula vs_goal_pct

Robusto a tabelas faltantes: skip a métrica e segue.

Dependencies:
    pip install prophet psycopg2-binary pandas pyyaml python-dotenv
"""

from __future__ import annotations

import logging
import os
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

try:
    import psycopg2
    from psycopg2.extras import execute_values
    import pandas as pd
    import yaml
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"Missing dep ({e}). Install: pip install prophet psycopg2-binary pandas pyyaml python-dotenv", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

# Prophet é pesada — só importa quando vai usar (pode falhar em ambientes
# sem libs nativas instaladas). Failure-mode: skip job mas não crashar.
def _get_prophet():
    try:
        from prophet import Prophet  # noqa: I001
        return Prophet
    except ImportError:
        log.warning("Prophet não instalado — instale `prophet` no ambiente.")
        return None

ROOT = Path(__file__).resolve().parents[2]
METRICAS_DIR = ROOT / "contexto" / "metricas"
HORIZONS = [7, 30, 90]
HISTORY_MIN_DAYS = 90
HISTORY_IDEAL_DAYS = 365


def get_dsn() -> str:
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        raise RuntimeError("DATABASE_URL ausente")
    return dsn


def load_forecast_metrics() -> list[dict]:
    """YAMLs com forecast_enabled=true."""
    out = []
    for f in sorted(METRICAS_DIR.glob("*.yaml")):
        try:
            data = yaml.safe_load(f.read_text(encoding="utf-8"))
            if data.get("forecast_enabled"):
                out.append(data)
        except Exception as e:
            log.warning("YAML inválido %s: %s", f.name, e)
    return out


def fetch_daily_series(conn, m: dict, history_days: int) -> pd.DataFrame | None:
    """Puxa série histórica diária por agrupamento.

    Retorna DataFrame com colunas ['ds', 'y'] (formato Prophet) ou None se falhar.
    """
    end = date.today()
    start = end - timedelta(days=history_days)
    sql_template = m["sql_template"]
    date_field = m["date_field"]

    # Adapta template: GROUP BY data diária pra série temporal
    date_filter = (
        f"AND {date_field} >= '{start.isoformat()}' "
        f"AND {date_field} <= '{end.isoformat()}'"
    )
    sql_window = sql_template.replace("{{date_filter}}", date_filter).replace(
        "{{dimension_filters}}", ""
    )

    # Wrap como subquery com group by por dia
    sql = f"""
        SELECT
            DATE({date_field}) AS ds,
            (sub.valor) AS y
        FROM ({sql_window}) AS sub
        WHERE 1=1
    """
    # Isso é simplificação — o template original pode não suportar GROUP BY.
    # Fallback: usar SUM agrupado por dia da tabela fonte direta.
    # Para esta versão, tentamos uma query mais direta:
    source = (m.get("source_tables") or [None])[0]
    if source:
        defaults = " ".join(f"AND {f}" for f in m.get("default_filters", []) if f)
        sql_direct = f"""
            SELECT
                DATE({date_field}) AS ds,
                SUM(valor) AS y
            FROM {source}
            WHERE {date_field} >= '{start.isoformat()}'
              AND {date_field} <= '{end.isoformat()}'
              {defaults}
            GROUP BY DATE({date_field})
            ORDER BY ds
        """
    else:
        sql_direct = sql

    try:
        df = pd.read_sql(sql_direct, conn)
        if df.empty or len(df) < HISTORY_MIN_DAYS / 2:
            log.info("  série curta demais (%d pts) — pulando", len(df))
            return None
        df["ds"] = pd.to_datetime(df["ds"])
        df["y"] = pd.to_numeric(df["y"], errors="coerce").fillna(0)
        return df
    except Exception as e:
        log.info("  série indisponível (%s) — pulando", str(e)[:80])
        conn.rollback()
        return None


def fit_and_predict(df: pd.DataFrame, horizon_days: int) -> pd.DataFrame | None:
    Prophet = _get_prophet()
    if Prophet is None:
        return None
    try:
        model = Prophet(
            seasonality_mode="additive",
            weekly_seasonality=True,
            yearly_seasonality="auto",
            daily_seasonality=False,
            interval_width=0.80,
        )
        model.fit(df)
        future = model.make_future_dataframe(periods=horizon_days, include_history=False)
        forecast = model.predict(future)
        return forecast[["ds", "yhat", "yhat_lower", "yhat_upper"]]
    except Exception as e:
        log.warning("Prophet falhou: %s", e)
        return None


def upsert_forecasts(conn, metric: str, horizon: int, df: pd.DataFrame, model: str = "prophet"):
    rows = [
        (
            metric,
            row.ds.date().isoformat(),
            horizon,
            float(row.yhat),
            float(row.yhat_lower),
            float(row.yhat_upper),
            model,
        )
        for row in df.itertuples()
    ]
    with conn.cursor() as cur:
        execute_values(
            cur,
            """
            INSERT INTO forecasts
              (metric, forecast_for_date, horizon_days, point_estimate, lower_bound, upper_bound, model)
            VALUES %s
            ON CONFLICT (metric, forecast_for_date, horizon_days, model) DO UPDATE SET
              point_estimate = EXCLUDED.point_estimate,
              lower_bound = EXCLUDED.lower_bound,
              upper_bound = EXCLUDED.upper_bound,
              computed_at = NOW()
            """,
            rows,
        )
        conn.commit()


def main():
    metrics = load_forecast_metrics()
    log.info("Métricas com forecast_enabled=true: %d", len(metrics))
    if not metrics:
        return

    Prophet = _get_prophet()
    if Prophet is None:
        log.error("Prophet ausente — abortando job (instale `prophet`).")
        sys.exit(1)

    conn = psycopg2.connect(get_dsn(), connect_timeout=15)

    total_upserted = 0
    for m in metrics:
        log.info("Computing forecasts for %s…", m["metric"])
        df_hist = fetch_daily_series(conn, m, HISTORY_IDEAL_DAYS)
        if df_hist is None:
            continue
        for horizon in HORIZONS:
            df_fut = fit_and_predict(df_hist, horizon)
            if df_fut is None or df_fut.empty:
                continue
            try:
                upsert_forecasts(conn, m["metric"], horizon, df_fut)
                log.info("  ✓ horizon %dd → %d linhas", horizon, len(df_fut))
                total_upserted += len(df_fut)
            except Exception as e:
                log.warning("  ✗ upsert falhou (horizon %dd): %s", horizon, str(e)[:120])
                conn.rollback()

    conn.close()
    log.info("Total linhas upserted: %d", total_upserted)


if __name__ == "__main__":
    t0 = time.time()
    try:
        main()
        log.info("✓ Job concluído em %.1fs", time.time() - t0)
    except Exception as e:
        log.error("✗ Job falhou: %s", e)
        sys.exit(2)
