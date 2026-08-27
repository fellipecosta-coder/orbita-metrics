"""GET /api/v2/forecast?metric=receita_total&horizon_days=30

Lookup direto da tabela `forecasts` pré-computada (Camada 4 PRD).
Cache 30min — forecasts são re-rodados pelo job Prophet 1x/dia.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_LONG
from ..db import fetch

router = APIRouter()


@router.get("/forecast")
async def forecast(
    metric: str = Query(..., min_length=1),
    horizon_days: int = Query(30, description="7, 30 ou 90"),
):
    if horizon_days not in (7, 30, 90):
        raise HTTPException(
            status_code=400, detail="horizon_days deve ser 7, 30 ou 90"
        )
    key = make_key("forecast", metric=metric, horizon=horizon_days)

    async def factory():
        rows = await fetch(
            "SELECT forecast_for_date, point_estimate, lower_bound, upper_bound, model "
            "FROM forecasts WHERE metric=$1 AND horizon_days=$2 "
            "AND forecast_for_date >= CURRENT_DATE "
            "ORDER BY forecast_for_date",
            metric, horizon_days,
        )
        if not rows:
            return {
                "metric": metric,
                "horizon_days": horizon_days,
                "points": [],
                "model": None,
                "total": {"point": 0, "lower": 0, "upper": 0},
            }
        points = [
            {
                "date": r["forecast_for_date"].isoformat(),
                "point": float(r["point_estimate"]),
                "lower": float(r["lower_bound"]),
                "upper": float(r["upper_bound"]),
            }
            for r in rows
        ]
        return {
            "metric": metric,
            "horizon_days": horizon_days,
            "model": rows[0]["model"],
            "points": points,
            "total": {
                "point": sum(p["point"] for p in points),
                "lower": sum(p["lower"] for p in points),
                "upper": sum(p["upper"] for p in points),
            },
        }

    try:
        return await cached(key, ttl_seconds=CACHE_TTL_LONG, factory=factory)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e)[:200])
