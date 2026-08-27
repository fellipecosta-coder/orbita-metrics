"""Healthcheck + smoke test."""
from __future__ import annotations

import time

from fastapi import APIRouter

from ..cache import _enabled as cache_enabled
from ..db import fetchone

router = APIRouter()


@router.get("/health")
async def health():
    t0 = time.perf_counter()
    db_ok = False
    db_ms: float | None = None
    try:
        row = await fetchone("SELECT 1 AS ok")
        db_ok = bool(row and row["ok"] == 1)
        db_ms = round((time.perf_counter() - t0) * 1000, 1)
    except Exception as e:
        return {
            "ok": False,
            "db": False,
            "cache": cache_enabled(),
            "error": str(e)[:200],
        }
    return {
        "ok": True,
        "db": db_ok,
        "db_ms": db_ms,
        "cache": cache_enabled(),
    }
