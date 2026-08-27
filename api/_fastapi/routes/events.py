"""GET /api/v2/events?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD&dominio=...

Read de eventos_negocio com filtros opcionais. Usado por:
- Chat tool `get_events` (futuro — migração do tool runner)
- Page /eventos
- Sidebar Acontecimentos da Semana (highlights)
"""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS
from ..db import fetch

router = APIRouter()

DominioKey = Literal[
    "vendas", "marketing", "financeiro", "operacoes",
    "rh", "tecnologia", "geral",
]
TipoKey = Literal[
    "campanha", "contratacao", "demissao", "preco", "produto",
    "sistema", "externo", "reorg", "meta_change",
]


@router.get("/events")
async def list_events(
    start_date: str = Query(..., description="YYYY-MM-DD"),
    end_date: str = Query(..., description="YYYY-MM-DD"),
    metric: str | None = Query(None, description="filtra metricas_afetadas"),
    dominio: DominioKey | None = Query(None),
    tipo: TipoKey | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
):
    key = make_key(
        "events",
        start=start_date, end=end_date,
        metric=metric or "", dominio=dominio or "", tipo=tipo or "",
        limit=limit,
    )

    async def factory():
        clauses = [
            "data_inicio >= $1::date",
            "data_inicio <= $2::date",
        ]
        params: list = [start_date, end_date]
        if dominio:
            params.append(dominio)
            clauses.append(f"dominio = ${len(params)}")
        if tipo:
            params.append(tipo)
            clauses.append(f"tipo = ${len(params)}")
        if metric:
            params.append([metric])
            clauses.append(f"metricas_afetadas && ${len(params)}::text[]")
        where = " AND ".join(clauses)
        params.append(limit)
        sql = (
            "SELECT id, data_inicio, data_fim, titulo, tipo, dominio, descricao, "
            "impacto_esperado, metricas_afetadas, pessoas_envolvidas, fonte, "
            "criado_por, criado_em "
            f"FROM eventos_negocio WHERE {where} ORDER BY data_inicio DESC LIMIT ${len(params)}"
        )
        rows = await fetch(sql, *params)
        return {
            "events": [
                {
                    "id": str(r["id"]),
                    "data_inicio": r["data_inicio"].isoformat(),
                    "data_fim": r["data_fim"].isoformat() if r["data_fim"] else None,
                    "titulo": r["titulo"],
                    "tipo": r["tipo"],
                    "dominio": r["dominio"],
                    "descricao": r["descricao"],
                    "impacto_esperado": r["impacto_esperado"],
                    "metricas_afetadas": list(r["metricas_afetadas"] or []),
                    "pessoas_envolvidas": list(r["pessoas_envolvidas"] or []),
                    "fonte": r["fonte"],
                    "criado_por": r["criado_por"],
                    "criado_em": r["criado_em"].isoformat() if r["criado_em"] else None,
                }
                for r in rows
            ],
            "total": len(rows),
        }

    try:
        return await cached(key, ttl_seconds=CACHE_TTL_METRICS, factory=factory)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e)[:200])
