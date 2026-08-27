"""Cache via Upstash Redis REST API.

Por que REST e não Redis protocol nativo? Em serverless (Vercel Functions)
não tem connection pool persistente — abrir socket TCP a cada invocação
custa mais que o ganho do binary protocol. REST é HTTP simples e Upstash
é otimizado pra isso.

Fallback: se env vars não estiverem set, usa dict in-memory (zera a cada
cold start, mas pelo menos não quebra em dev).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import time
from typing import Any

import httpx

from .config import (
    UPSTASH_REDIS_REST_TOKEN,
    UPSTASH_REDIS_REST_URL,
)

_client: httpx.AsyncClient | None = None
_memory_store: dict[str, tuple[float, Any]] = {}  # key → (expires_at, value)


def _enabled() -> bool:
    return bool(UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)


async def _get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            base_url=UPSTASH_REDIS_REST_URL,
            headers={"Authorization": f"Bearer {UPSTASH_REDIS_REST_TOKEN}"},
            timeout=2.5,
        )
    return _client


def make_key(prefix: str, **kwargs: Any) -> str:
    """Constrói chave determinística a partir do prefixo + kwargs ordenados.

    Ex: make_key("aquisicao", periodo="mtd") → "orbita:aquisicao:periodo=mtd"
    """
    parts = [f"{k}={v}" for k, v in sorted(kwargs.items())]
    payload = ":".join(parts)
    if len(payload) > 200:
        # Hash se ficar grande demais (chaves Redis aceitam até 512MB mas sujam logs)
        payload = hashlib.sha256(payload.encode()).hexdigest()[:32]
    return f"orbita:{prefix}:{payload}"


async def get(key: str) -> Any | None:
    if not _enabled():
        item = _memory_store.get(key)
        if item is None:
            return None
        expires_at, value = item
        if expires_at < time.time():
            _memory_store.pop(key, None)
            return None
        return value
    try:
        client = await _get_client()
        r = await client.get(f"/get/{key}")
        if r.status_code != 200:
            return None
        result = r.json().get("result")
        if result is None:
            return None
        return json.loads(result)
    except (httpx.HTTPError, json.JSONDecodeError, asyncio.TimeoutError):
        return None  # cache miss em qualquer falha — degrade gracefully


async def setex(key: str, ttl_seconds: int, value: Any) -> None:
    if not _enabled():
        _memory_store[key] = (time.time() + ttl_seconds, value)
        return
    try:
        client = await _get_client()
        encoded = json.dumps(value, default=str)
        # SETEX via pipeline-style URL: POST /setex/key/ttl com body sendo o valor
        await client.post(
            f"/setex/{key}/{ttl_seconds}",
            content=encoded,
            headers={"Content-Type": "text/plain"},
        )
    except (httpx.HTTPError, asyncio.TimeoutError):
        pass  # silently fail — não bloquear request por falha de cache


async def delete(key: str) -> None:
    if not _enabled():
        _memory_store.pop(key, None)
        return
    try:
        client = await _get_client()
        await client.get(f"/del/{key}")
    except (httpx.HTTPError, asyncio.TimeoutError):
        pass


async def cached(
    key: str,
    ttl_seconds: int,
    factory,  # async callable that produces the value on miss
) -> Any:
    """Read-through cache helper. Tenta GET; se MISS executa factory e SET."""
    hit = await get(key)
    if hit is not None:
        return hit
    value = await factory()
    await setex(key, ttl_seconds, value)
    return value
