"""GET /api/v2/metrics — lista métricas disponíveis (dos YAMLs)
GET /api/v2/metrics/{slug}?periodo=mtd&dimensions=closer,produto

Endpoint genérico baseado nos YAMLs em contexto/metricas/. Cache 5min.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS
from ..db import fetch
from ..util.metrics_yaml import build_sql, list_metrics, load_metric
from ..util.periods import PeriodKey, resolve_period

router = APIRouter()


@router.get("/metrics")
async def metrics_index():
    """Lista todas as métricas disponíveis (dos YAMLs)."""
    return {"metrics": list_metrics()}


@router.get("/metrics/{slug}")
async def metric_query(
    slug: str,
    periodo: PeriodKey = Query("mtd"),
    dimensions: str | None = Query(
        None, description="CSV de dimensões (ex: 'closer,produto')"
    ),
):
    dims = [d.strip() for d in dimensions.split(",")] if dimensions else None

    try:
        spec = load_metric(slug)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"métrica '{slug}' não existe")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    period = resolve_period(periodo)

    try:
        sql = build_sql(spec, period.start.isoformat(), period.end.isoformat(), dims)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    key = make_key(
        "metric",
        slug=slug,
        periodo=periodo,
        dims=dimensions or "",
    )

    async def factory():
        rows = await fetch(sql)
        return {
            "metric": spec.get("metric") or slug,
            "display_name": spec.get("display_name") or slug,
            "period": period.to_iso(),
            "dimensions": dims or [],
            "data": [dict(r) for r in rows],
            "row_count": len(rows),
        }

    try:
        return await cached(key, ttl_seconds=CACHE_TTL_METRICS, factory=factory)
    except Exception as e:
        # Não expor SQL completo em erro pro client — só mensagem curta
        raise HTTPException(status_code=500, detail=str(e)[:200])
