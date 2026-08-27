"""Store — persistencia de dados pre-computados.

No Vercel, nao temos Redis nem filesystem persistente.
Opcoes:
1. In-memory cache (perde no cold start, mas rapido)
2. Vercel Blob (persistente, ~50ms de read)

Esta implementacao usa in-memory com fallback.
Para Vercel Blob, basta trocar _write/_read por HTTP calls.
"""

import json
import time
import logging
from typing import Any

logger = logging.getLogger(__name__)

# In-memory store — persiste entre requests na mesma instancia
_STORE: dict[str, Any] = {}
_STORE_META: dict[str, float] = {}  # key -> timestamp


def write(key: str, data: dict, ttl: int = 900) -> None:
    """Escreve dados pre-computados no store.

    Args:
        key: ex "dashboard/month/2026-04"
        data: dict serializavel para JSON
        ttl: tempo de vida em segundos (default 15 min)
    """
    _STORE[key] = data
    _STORE_META[key] = time.time()
    logger.info(f"Store: wrote {key} ({len(json.dumps(data))} bytes)")


def read(key: str, max_age: int = 900) -> dict | None:
    """Le dados do store. Retorna None se nao existe ou expirou.

    Args:
        key: ex "dashboard/month/2026-04"
        max_age: idade maxima em segundos
    """
    if key not in _STORE:
        return None
    age = time.time() - _STORE_META.get(key, 0)
    if age > max_age:
        return None
    return _STORE[key]


def read_or_compute(key: str, compute_fn, max_age: int = 900) -> dict:
    """Le do cache ou computa se necessario.

    Pattern inspirado no Celery: tenta cache primeiro, computa se miss.
    """
    cached = read(key, max_age)
    if cached is not None:
        logger.info(f"Store: cache HIT for {key}")
        return cached

    logger.info(f"Store: cache MISS for {key}, computing...")
    data = compute_fn()
    write(key, data)
    return data


def get_meta() -> dict:
    """Retorna metadata do ultimo pipeline run."""
    return read("_meta/last-run") or {"status": "never_run"}


def write_meta(meta: dict) -> None:
    """Escreve metadata do pipeline run."""
    write("_meta/last-run", meta, ttl=86400)  # 24h


def list_keys() -> list[str]:
    """Lista todas as keys no store."""
    return list(_STORE.keys())


def clear() -> None:
    """Limpa todo o store."""
    _STORE.clear()
    _STORE_META.clear()
