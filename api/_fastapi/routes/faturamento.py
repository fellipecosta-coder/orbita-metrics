"""GET /api/v2/faturamento?periodo=mtd&lente=categoria

Endpoint dedicado à camada de pré-processamento canônica
(docs/levantamento_preprocessamento_areas.md, decisão #12).

Retorna faturamento bruto (Montante) do período recortado por uma das duas
lentes canônicas:

- `lente=categoria` (default): Aquisicao · Renovacao · Ascensao
- `lente=natureza`: Novo (Aquisicao+Ascensao) · Recorrente (Renovacao)
- `lente=ambas`: emite as duas

A categoria é derivada via `api._lib.categorias.categoria_sql_case()` —
fonte única de verdade pro mapeamento `tipo_venda` → categoria canônica.
"""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS, RECEITA_WHERE_BASE
from ..db import gather_queries
from ..util.periods import Period, PeriodKey, previous_period, resolve_period
from api._lib.categorias import (
    Categoria,
    Natureza,
    categoria_sql_case,
)

router = APIRouter()

Lente = Literal["categoria", "natureza", "ambas"]


def _where_range(p: Period, *, include_pendente: bool) -> str:
    """Monta WHERE da janela. include_pendente=True relaxa filtro pra CS
    (decisão #7: Hub Jan–Abr ainda em refresh)."""
    base = (
        "assinatura IN ('Assinado','Pendente') AND ano != 1899"
        if include_pendente
        else RECEITA_WHERE_BASE
    )
    return (
        f"{base} "
        f"AND data_referencia_fechamento_date >= '{p.start.isoformat()}' "
        f"AND data_referencia_fechamento_date <= '{p.end.isoformat()}'"
    )


async def _build_payload(
    periodo: PeriodKey,
    lente: Lente,
    include_pendente: bool,
) -> dict[str, Any]:
    period = resolve_period(periodo)
    prev = previous_period(period)
    where_curr = _where_range(period, include_pendente=include_pendente)
    where_prev = _where_range(prev, include_pendente=include_pendente)

    cat_expr = categoria_sql_case("tipo_venda")

    queries: list[tuple[str, tuple[Any, ...]]] = [
        # 0: agregado por categoria canônica (atual)
        (
            f"SELECT ({cat_expr}) AS categoria, "
            f"COUNT(*) AS qtd, "
            f"COALESCE(SUM(valor),0) AS montante, "
            f"COALESCE(SUM(receita),0) AS receita "
            f"FROM hub WHERE {where_curr} GROUP BY 1",
            (),
        ),
        # 1: mesmo agregado pro período anterior (pra delta)
        (
            f"SELECT ({cat_expr}) AS categoria, "
            f"COALESCE(SUM(valor),0) AS montante "
            f"FROM hub WHERE {where_prev} GROUP BY 1",
            (),
        ),
    ]
    results = await gather_queries(queries)

    cat_curr: dict[str, dict[str, float | int]] = {
        Categoria.AQUISICAO.value: {"qtd": 0, "montante": 0.0, "receita": 0.0},
        Categoria.ASCENSAO.value: {"qtd": 0, "montante": 0.0, "receita": 0.0},
        Categoria.RENOVACAO.value: {"qtd": 0, "montante": 0.0, "receita": 0.0},
    }
    for r in results[0]:
        c = r["categoria"]
        if c not in cat_curr:
            continue
        cat_curr[c]["qtd"] = int(r["qtd"])
        cat_curr[c]["montante"] = float(r["montante"])
        cat_curr[c]["receita"] = float(r["receita"])

    cat_prev: dict[str, float] = {}
    for r in results[1]:
        cat_prev[r["categoria"]] = float(r["montante"])

    # Deltas por categoria
    for c, valores in cat_curr.items():
        anterior = cat_prev.get(c, 0.0)
        atual_m = float(valores["montante"])
        valores["montante_anterior"] = anterior
        valores["delta_pct"] = (
            (atual_m - anterior) / anterior if anterior > 0 else None
        )

    # Natureza derivada
    nat_curr = {
        Natureza.NOVO.value: {
            "qtd": int(cat_curr[Categoria.AQUISICAO.value]["qtd"])
                   + int(cat_curr[Categoria.ASCENSAO.value]["qtd"]),
            "montante": float(cat_curr[Categoria.AQUISICAO.value]["montante"])
                       + float(cat_curr[Categoria.ASCENSAO.value]["montante"]),
            "receita": float(cat_curr[Categoria.AQUISICAO.value]["receita"])
                      + float(cat_curr[Categoria.ASCENSAO.value]["receita"]),
        },
        Natureza.RECORRENTE.value: {
            "qtd": int(cat_curr[Categoria.RENOVACAO.value]["qtd"]),
            "montante": float(cat_curr[Categoria.RENOVACAO.value]["montante"]),
            "receita": float(cat_curr[Categoria.RENOVACAO.value]["receita"]),
        },
    }

    total_montante = sum(float(v["montante"]) for v in cat_curr.values())
    total_receita = sum(float(v["receita"]) for v in cat_curr.values())

    payload: dict[str, Any] = {
        "period": period.to_iso(),
        "previous_period": prev.to_iso(),
        "include_pendente": include_pendente,
        "total": {
            "montante": total_montante,
            "receita": total_receita,
            "qtd": sum(int(v["qtd"]) for v in cat_curr.values()),
        },
    }
    if lente in ("categoria", "ambas"):
        payload["categorias"] = cat_curr
    if lente in ("natureza", "ambas"):
        payload["natureza"] = nat_curr
    return payload


@router.get("/faturamento")
async def faturamento(
    periodo: PeriodKey = Query("mtd"),
    lente: Lente = Query("categoria"),
    include_pendente: bool = Query(
        False,
        description=(
            "Se True, relaxa filtro pra incluir contratos Pendentes (CS — Hub "
            "Jan–Abr 2026 em refresh). Decisão #7 do levantamento."
        ),
    ),
):
    key = make_key(
        "faturamento", periodo=periodo, lente=lente,
        pendente="1" if include_pendente else "0",
    )
    return await cached(
        key,
        ttl_seconds=CACHE_TTL_METRICS,
        factory=lambda: _build_payload(periodo, lente, include_pendente),
    )
