"""Pool asyncpg pra Supabase Postgres.

Em serverless cada invocação inicia um processo — não existe "pool quente"
entre requests. Mantemos um pool por processo (vai persistir enquanto o
container ficar warm) com tamanho pequeno pra não estourar conn limit do
Supabase (default ~60).
"""
from __future__ import annotations

import asyncio
from typing import Any

import asyncpg

from .config import DATABASE_URL

_pool: asyncpg.Pool | None = None
_pool_lock = asyncio.Lock()


async def get_pool() -> asyncpg.Pool:
    global _pool
    if _pool is not None:
        return _pool
    async with _pool_lock:
        if _pool is None:
            if not DATABASE_URL:
                raise RuntimeError("DATABASE_URL não configurada")
            _pool = await asyncpg.create_pool(
                dsn=DATABASE_URL,
                min_size=1,
                max_size=3,
                command_timeout=10,
                statement_cache_size=0,  # Supabase pgbouncer não suporta prepared statements
            )
    return _pool


async def fetch(query: str, *args: Any) -> list[asyncpg.Record]:
    pool = await get_pool()
    async with pool.acquire() as conn:
        return await conn.fetch(query, *args)


async def fetchone(query: str, *args: Any) -> asyncpg.Record | None:
    pool = await get_pool()
    async with pool.acquire() as conn:
        return await conn.fetchrow(query, *args)


async def gather_queries(queries: list[tuple[str, tuple[Any, ...]]]) -> list[list[asyncpg.Record]]:
    """Executa N queries em paralelo (cada uma numa conn do pool).

    Cada item de `queries` é (sql, params). Retorna lista de resultados
    na mesma ordem. Esse é o gato — substitui as 7 chamadas sequenciais
    do Next.js antigo por 7 paralelas, derrubando latência total.
    """
    pool = await get_pool()

    async def _run(sql: str, args: tuple[Any, ...]) -> list[asyncpg.Record]:
        async with pool.acquire() as conn:
            return await conn.fetch(sql, *args)

    return await asyncio.gather(*[_run(sql, args) for sql, args in queries])
