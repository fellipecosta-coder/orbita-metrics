"""GET /api/v2/temporal/series — série temporal multi-grão.

Spec: docs/spec_pipeline_preprocessamento.md v1.0 §12.

Retorna série de faturamento (Montante) + receita (Cash) por bucket no
`grao` escolhido (dia/semana/mes/trimestre/semestre/ano), com:
  - Janela atual
  - Janela anterior (mesmo tamanho)
  - YoY (mesma janela 1 ano atrás)

Sempre quebra também por Categoria canônica (Aquisição/Renovação/Ascensão)
e Natureza (Novo/Recorrente) — o front escolhe qual lente exibir.

# Query params
  - grao:     dia | semana | mes | trimestre | semestre | ano  (default: mes)
  - atalho:   atalho de janela (ex: mtd, qtd, ytd, ultimos_30, mes_2026-05).
              Sobrescreve inicio/fim se passado.
  - inicio:   YYYY-MM-DD
  - fim:      YYYY-MM-DD
  - dims:     csv de dimensões adicionais (default: 'categoria,natureza')
              Aceita: categoria, natureza, closer, produto.
  - include_pendente: true|false (decisão #7 — CS pode incluir Pendente)

# Resposta
  {
    "grao": "mes",
    "janela": {"inicio": "...", "fim": "..."},
    "atual":     [{"bucket": "...", "categoria": "...", "natureza": "...",
                   "montante": ..., "receita": ..., "qtd": ...}, ...],
    "anterior":  [...],
    "yoy":       [...],
    "totais": {
      "atual":    {"montante": ..., "receita": ..., "qtd": ...},
      "anterior": {...},
      "yoy":      {...}
    },
    "deltas": {
      "vs_anterior_pct": ...,
      "vs_yoy_pct": ...
    }
  }
"""
from __future__ import annotations

import asyncio
from datetime import date
from typing import Any, Optional

from fastapi import APIRouter, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS, RECEITA_WHERE_BASE
from ..db import gather_queries
from api._lib.categorias import (
    categoria_sql_case,
    natureza_sql_case,
)
from api._lib.temporal import (
    Grao,
    Janela,
    comparar,
    grain_sql_bucket,
    janela as resolve_atalho,
    grain_label_format,
)

router = APIRouter()


_DIMS_PERMITIDAS = {"categoria", "natureza", "closer", "produto"}


def _build_dim_select(dims: list[str]) -> tuple[str, str, list[str]]:
    """Retorna (select_extra, group_by_extra, lista_chaves) para os dims."""
    selects = []
    groups = []
    keys = []
    for d in dims:
        if d == "categoria":
            selects.append(f"({categoria_sql_case('tipo_venda')}) AS categoria")
            groups.append("categoria")
            keys.append("categoria")
        elif d == "natureza":
            # `natureza` deriva de `categoria` — pra evitar duplicar a CASE,
            # mantemos o select e o GROUP BY equivalente.
            selects.append(f"({natureza_sql_case('tipo_venda')}) AS natureza")
            groups.append("natureza")
            keys.append("natureza")
        elif d == "closer":
            selects.append("COALESCE(NULLIF(trim(closer),''), '(sem closer)') AS closer")
            groups.append("closer")
            keys.append("closer")
        elif d == "produto":
            selects.append("COALESCE(NULLIF(trim(produto),''), '(sem produto)') AS produto")
            groups.append("produto")
            keys.append("produto")
    select_str = (", " + ", ".join(selects)) if selects else ""
    group_str = (", " + ", ".join(groups)) if groups else ""
    return select_str, group_str, keys


def _where_range(j: Janela, *, include_pendente: bool) -> str:
    base = (
        "assinatura IN ('Assinado','Pendente') AND ano != 1899"
        if include_pendente
        else RECEITA_WHERE_BASE
    )
    return (
        f"{base} "
        f"AND data_referencia_fechamento_date >= '{j.inicio.isoformat()}' "
        f"AND data_referencia_fechamento_date <= '{j.fim.isoformat()}'"
    )


async def _build_payload(
    grao: Grao,
    atalho: Optional[str],
    inicio: Optional[str],
    fim: Optional[str],
    dims_csv: str,
    include_pendente: bool,
) -> dict[str, Any]:
    # 1. Resolve janela
    if atalho:
        j = resolve_atalho(atalho)
    elif inicio and fim:
        j = Janela(date.fromisoformat(inicio), date.fromisoformat(fim))
    else:
        j = resolve_atalho("mtd")
    janelas = comparar(j)

    # 2. Resolve dims
    dims = [d.strip() for d in dims_csv.split(",") if d.strip() and d.strip() in _DIMS_PERMITIDAS]
    select_extra, group_extra, dim_keys = _build_dim_select(dims)
    bucket_sql = grain_sql_bucket(grao, "data_referencia_fechamento_date")

    # 3. Query por bucket × dims pra cada janela
    def _q(j_alvo: Janela) -> str:
        return (
            f"SELECT {bucket_sql} AS bucket{select_extra}, "
            f"COUNT(*) AS qtd, "
            f"COALESCE(SUM(valor),0) AS montante, "
            f"COALESCE(SUM(receita),0) AS receita "
            f"FROM hub WHERE {_where_range(j_alvo, include_pendente=include_pendente)} "
            f"GROUP BY bucket{group_extra} "
            f"ORDER BY bucket"
        )

    queries: list[tuple[str, tuple[Any, ...]]] = [
        (_q(janelas["atual"]), ()),
        (_q(janelas["anterior"]), ()),
        (_q(janelas["yoy"]), ()),
    ]
    results = await gather_queries(queries)

    def _row_to_dict(r: dict) -> dict:
        bucket = r["bucket"]
        if isinstance(bucket, date):
            label = grain_label_format(grao, bucket)
        else:
            label = str(bucket)
        out: dict[str, Any] = {
            "bucket": label,
            "bucket_date": bucket.isoformat() if isinstance(bucket, date) else None,
            "qtd": int(r["qtd"]),
            "montante": float(r["montante"]),
            "receita": float(r["receita"]),
        }
        for k in dim_keys:
            out[k] = r.get(k)
        return out

    atual_rows = [_row_to_dict(r) for r in results[0]]
    anterior_rows = [_row_to_dict(r) for r in results[1]]
    yoy_rows = [_row_to_dict(r) for r in results[2]]

    def _totalize(rows: list[dict]) -> dict[str, float | int]:
        return {
            "montante": sum(r["montante"] for r in rows),
            "receita": sum(r["receita"] for r in rows),
            "qtd": sum(r["qtd"] for r in rows),
        }

    totais = {
        "atual": _totalize(atual_rows),
        "anterior": _totalize(anterior_rows),
        "yoy": _totalize(yoy_rows),
    }
    m_at = totais["atual"]["montante"]
    m_ant = totais["anterior"]["montante"]
    m_yoy = totais["yoy"]["montante"]
    deltas = {
        "vs_anterior_pct": ((m_at - m_ant) / m_ant) if m_ant > 0 else None,
        "vs_yoy_pct": ((m_at - m_yoy) / m_yoy) if m_yoy > 0 else None,
    }

    return {
        "grao": grao,
        "dims": dim_keys,
        "janelas": {k: v.to_iso() for k, v in janelas.items()},
        "atual": atual_rows,
        "anterior": anterior_rows,
        "yoy": yoy_rows,
        "totais": totais,
        "deltas": deltas,
        "include_pendente": include_pendente,
    }


@router.get("/temporal/series")
async def temporal_series(
    grao: Grao = Query("mes"),
    atalho: Optional[str] = Query(None, description="mtd · qtd · ytd · ultimos_30 · mes_YYYY-MM · ano_YYYY"),
    inicio: Optional[str] = Query(None, description="YYYY-MM-DD"),
    fim: Optional[str] = Query(None, description="YYYY-MM-DD"),
    dims: str = Query("categoria,natureza", description="csv: categoria, natureza, closer, produto"),
    include_pendente: bool = Query(False),
):
    key = make_key(
        "temporal",
        grao=grao,
        atalho=atalho or "",
        inicio=inicio or "",
        fim=fim or "",
        dims=dims,
        pendente="1" if include_pendente else "0",
    )
    return await cached(
        key,
        ttl_seconds=CACHE_TTL_METRICS,
        factory=lambda: _build_payload(grao, atalho, inicio, fim, dims, include_pendente),
    )


# ---------------------------------------------------------------------------
# /temporal/drill — operações atômicas (grão de fato) de um bucket
# ---------------------------------------------------------------------------

def _resolve_bucket_to_window(grao: Grao, bucket_value: str) -> Janela:
    """Converte um bucket label (ex: '2026-06', '2026-W23') na janela de datas."""
    from datetime import datetime, timedelta
    if grao == "dia":
        d = date.fromisoformat(bucket_value)
        return Janela(d, d)
    if grao == "mes":
        # bucket: 'YYYY-MM-DD' (first day of month) ou 'YYYY-MM'
        try:
            d = date.fromisoformat(bucket_value)
        except ValueError:
            y, m = bucket_value.split("-")
            d = date(int(y), int(m), 1)
        inicio = d.replace(day=1)
        if inicio.month == 12:
            fim = date(inicio.year, 12, 31)
        else:
            fim = date(inicio.year, inicio.month + 1, 1) - timedelta(days=1)
        return Janela(inicio, fim)
    if grao == "semana":
        # ISO week label 'YYYY-Www' ou date da segunda-feira (vinda do date_trunc)
        try:
            d = date.fromisoformat(bucket_value)
        except ValueError:
            y, w = bucket_value.split("-W")
            d = datetime.strptime(f"{y}-W{int(w):02d}-1", "%G-W%V-%u").date()
        # date_trunc('week') no Postgres retorna segunda-feira
        inicio = d - timedelta(days=d.weekday())
        return Janela(inicio, inicio + timedelta(days=6))
    if grao == "trimestre":
        try:
            d = date.fromisoformat(bucket_value)
        except ValueError:
            y, q = bucket_value.split("-Q")
            d = date(int(y), (int(q) - 1) * 3 + 1, 1)
        q_idx = (d.month - 1) // 3
        inicio = date(d.year, q_idx * 3 + 1, 1)
        if q_idx == 3:
            fim = date(d.year, 12, 31)
        else:
            fim = date(d.year, (q_idx + 1) * 3 + 1, 1) - timedelta(days=1)
        return Janela(inicio, fim)
    if grao == "semestre":
        try:
            d = date.fromisoformat(bucket_value)
        except ValueError:
            y, s = bucket_value.split("-S")
            d = date(int(y), 1 if s == "1" else 7, 1)
        if d.month <= 6:
            return Janela(date(d.year, 1, 1), date(d.year, 6, 30))
        return Janela(date(d.year, 7, 1), date(d.year, 12, 31))
    if grao == "ano":
        y = int(bucket_value[:4])
        return Janela(date(y, 1, 1), date(y, 12, 31))
    raise ValueError(f"grao invalido pra drill: {grao}")


def _filtro_categoria(categoria: Optional[str]) -> str:
    """Gera filtro AND extra pra restringir a uma categoria canônica."""
    if not categoria:
        return ""
    return f"AND ({categoria_sql_case('tipo_venda')}) = '{categoria}'"


def _filtro_natureza(natureza: Optional[str]) -> str:
    """Gera filtro AND extra pra restringir a uma natureza canônica (Novo/Recorrente)."""
    if not natureza:
        return ""
    return f"AND ({natureza_sql_case('tipo_venda')}) = '{natureza}'"


def _sanitize_param(s: str) -> str:
    """Escapa aspas simples pra interpolação SQL. Defesa contra inj. simples
    (note: `run_metric_sql` no Postgres já valida SELECT-only)."""
    return s.replace("'", "''")


def _filtro_closer(closer: Optional[str]) -> str:
    """Match exato (case-insensitive) por closer."""
    if not closer:
        return ""
    safe = _sanitize_param(closer)
    return f"AND lower(trim(closer)) = lower(trim('{safe}'))"


def _filtro_produto(produto: Optional[str]) -> str:
    if not produto:
        return ""
    safe = _sanitize_param(produto)
    return f"AND lower(trim(produto)) = lower(trim('{safe}'))"


async def _build_drill(
    grao: Optional[Grao],
    bucket: Optional[str],
    inicio: Optional[str],
    fim: Optional[str],
    categoria: Optional[str],
    natureza: Optional[str],
    closer: Optional[str],
    produto: Optional[str],
    include_pendente: bool,
    limit: int,
) -> dict[str, Any]:
    # Resolve janela: ou (inicio + fim) direto, ou (grao + bucket).
    if inicio and fim:
        j = Janela(date.fromisoformat(inicio), date.fromisoformat(fim))
    elif grao and bucket:
        j = _resolve_bucket_to_window(grao, bucket)
    else:
        raise ValueError("drill requer (inicio+fim) ou (grao+bucket)")
    where = _where_range(j, include_pendente=include_pendente)
    # Combina filtros — categoria, natureza, closer, produto.
    # Categoria + natureza são mutuamente exclusivos no UX, mas o backend
    # combina ambos se mandar (AND).
    extra_filters = " ".join(
        f for f in (
            _filtro_categoria(categoria),
            _filtro_natureza(natureza),
            _filtro_closer(closer),
            _filtro_produto(produto),
        ) if f
    )
    cat_expr = categoria_sql_case("tipo_venda")
    nat_expr = natureza_sql_case("tipo_venda")

    # Query: operações ordenadas por montante desc
    sql_ops = (
        f"SELECT "
        f"data_referencia_fechamento_date AS data, "
        f"COALESCE(NULLIF(trim(closer),''), '(sem closer)') AS closer, "
        f"COALESCE(NULLIF(trim(produto),''), '(sem produto)') AS produto, "
        f"tipo_venda, "
        f"({cat_expr}) AS categoria, "
        f"({nat_expr}) AS natureza, "
        f"valor AS montante, "
        f"receita "
        f"FROM hub WHERE {where} {extra_filters} "
        f"ORDER BY valor DESC, data DESC "
        f"LIMIT {int(limit)}"
    )

    # Resumo: total / qtd / por closer / por produto
    sql_resumo = (
        f"SELECT "
        f"COUNT(*) AS qtd, "
        f"COALESCE(SUM(valor),0) AS montante, "
        f"COALESCE(SUM(receita),0) AS receita "
        f"FROM hub WHERE {where} {extra_filters}"
    )
    sql_by_closer = (
        f"SELECT COALESCE(NULLIF(trim(closer),''), '(sem closer)') AS closer, "
        f"COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS montante "
        f"FROM hub WHERE {where} {extra_filters} "
        f"GROUP BY 1 ORDER BY 3 DESC LIMIT 10"
    )
    sql_by_produto = (
        f"SELECT COALESCE(NULLIF(trim(produto),''), '(sem produto)') AS produto, "
        f"COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS montante "
        f"FROM hub WHERE {where} {extra_filters} "
        f"GROUP BY 1 ORDER BY 3 DESC LIMIT 10"
    )

    queries: list[tuple[str, tuple[Any, ...]]] = [
        (sql_ops, ()),
        (sql_resumo, ()),
        (sql_by_closer, ()),
        (sql_by_produto, ()),
    ]
    results = await gather_queries(queries)

    ops = [
        {
            "data": r["data"].isoformat() if r["data"] else None,
            "closer": r["closer"],
            "produto": r["produto"],
            "tipo_venda": r["tipo_venda"],
            "categoria": r["categoria"],
            "natureza": r["natureza"],
            "montante": float(r["montante"]),
            "receita": float(r["receita"]),
        }
        for r in (results[0] or [])
    ]
    resumo_row = results[1][0] if results[1] else None
    resumo = {
        "qtd": int(resumo_row["qtd"]) if resumo_row else 0,
        "montante": float(resumo_row["montante"]) if resumo_row else 0,
        "receita": float(resumo_row["receita"]) if resumo_row else 0,
    }
    by_closer = [
        {"closer": r["closer"], "qtd": int(r["qtd"]), "montante": float(r["montante"])}
        for r in (results[2] or [])
    ]
    by_produto = [
        {"produto": r["produto"], "qtd": int(r["qtd"]), "montante": float(r["montante"])}
        for r in (results[3] or [])
    ]

    return {
        "grao": grao,
        "bucket": bucket,
        "janela": j.to_iso(),
        "categoria": categoria,
        "natureza": natureza,
        "closer": closer,
        "produto": produto,
        "resumo": resumo,
        "by_closer": by_closer,
        "by_produto": by_produto,
        "operacoes": ops,
        "limit": limit,
        "truncated": resumo["qtd"] > limit,
    }


@router.get("/temporal/drill")
async def temporal_drill(
    grao: Optional[Grao] = Query(None, description="Necessário se bucket for passado"),
    bucket: Optional[str] = Query(None, description="Label do bucket (ex: '2026-06-01' pra mes, '2026-Q2' pra trim)"),
    inicio: Optional[str] = Query(None, description="YYYY-MM-DD. Alternativa a grao+bucket pra drill por janela custom"),
    fim: Optional[str] = Query(None, description="YYYY-MM-DD. Acompanha `inicio`"),
    categoria: Optional[str] = Query(None, description="Aquisicao | Ascensao | Renovacao | Outros"),
    natureza: Optional[str] = Query(None, description="Novo | Recorrente"),
    closer: Optional[str] = Query(None, description="Match exato case-insensitive"),
    produto: Optional[str] = Query(None, description="Match exato case-insensitive"),
    include_pendente: bool = Query(False),
    limit: int = Query(100, ge=1, le=500),
):
    # Validação: precisa de (grao+bucket) ou (inicio+fim)
    if not ((grao and bucket) or (inicio and fim)):
        from fastapi import HTTPException
        raise HTTPException(
            status_code=400,
            detail="drill requer (grao+bucket) ou (inicio+fim)",
        )
    key = make_key(
        "temporal_drill",
        grao=grao or "",
        bucket=bucket or "",
        inicio=inicio or "",
        fim=fim or "",
        categoria=categoria or "",
        natureza=natureza or "",
        closer=closer or "",
        produto=produto or "",
        pendente="1" if include_pendente else "0",
        limit=str(limit),
    )
    return await cached(
        key,
        ttl_seconds=CACHE_TTL_METRICS,
        factory=lambda: _build_drill(
            grao, bucket, inicio, fim,
            categoria, natureza, closer, produto,
            include_pendente, limit,
        ),
    )
