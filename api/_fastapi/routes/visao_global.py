"""GET /api/v2/visao-global

Visão global concisa do **Faturamento Global** em 4 janelas (semana/mês/trimestre/
ano), cada uma com realizado vs meta + pace + projeção + ritmo. Alimenta o bloco
novo do Hub e (futuramente) o AuditPayload das 4 janelas do Gatekeeper.

- **Meta**: tabela `metas` (metric='receita_total' = Faturamento Global), distribuída
  por **dias úteis** — semana derivada do(s) mês(es) que toca. Motor em
  `api/_lib/metas/engine.py`; dias úteis/feriados em `api/_lib/calendar_br.py`.
- **Realizado**: mesma fonte/filtro da métrica `receita_total`
  (`SUM(valor) FROM hub WHERE assinatura='Assinado' AND ano<>1899`), por janela
  [início, hoje]. Garante que o número bate com o `/aquisicao-global` e o chat.

Aditivo (memória feedback_estrutura_aditiva): não altera `receita-live`, métricas
nem `meta_anual.py`. Só adiciona esta rota (registrada em main.py).

Cache: 5 min via Upstash (`?nocache=true` ignora). RBAC fica na camada Next.js
(mesmo padrão dos endpoints irmãos chamados via apiPyGet).
"""
from __future__ import annotations

import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS
from ..db import gather_queries, fetch

# Import do _lib (pacote irmão de _fastapi) — mesmo scaffolding de receita.py
_API_DIR = Path(__file__).resolve().parent.parent.parent
if str(_API_DIR) not in sys.path:
    sys.path.insert(0, str(_API_DIR))

from _lib.metas import engine as meta_engine  # noqa: E402

router = APIRouter()

BRT = timezone(timedelta(hours=-3))
JANELAS = ("semana", "mes", "trimestre", "ano")

# Realizado: idêntico ao sql_template de contexto/metricas/receita_total.yaml,
# parametrizado por [início, hoje] da janela.
REALIZADO_SQL = (
    "SELECT COALESCE(SUM(valor), 0) AS valor FROM hub "
    "WHERE assinatura = 'Assinado' AND ano <> 1899 "
    "AND data_referencia_fechamento_date >= $1 "
    "AND data_referencia_fechamento_date <= $2"
)

META_SQL = (
    "SELECT periodo, ano, mes, trimestre, valor FROM metas "
    "WHERE metric = 'receita_total'"
)


def _today_brt() -> date:
    return datetime.now(BRT).date()


async def _build_meta_source() -> "meta_engine.DictMetaSource":
    """Lê `metas` (receita_total) → DictMetaSource consumido pelo motor."""
    rows = await fetch(META_SQL)
    src = meta_engine.DictMetaSource()
    for r in rows:
        periodo, valor = r["periodo"], float(r["valor"])
        if periodo == "mensal" and r["mes"] is not None:
            src.mensais[(r["ano"], r["mes"])] = valor
        elif periodo == "trimestral" and r["trimestre"] is not None:
            src.trimestrais[(r["ano"], r["trimestre"])] = valor
        elif periodo == "anual":
            src.anuais[r["ano"]] = valor
    return src


@router.get("/visao-global")
async def visao_global(nocache: bool = Query(False)) -> dict[str, Any]:
    hoje = _today_brt()
    key = make_key("visao-global", dia=hoje.isoformat())

    async def factory() -> dict[str, Any]:
        src = await _build_meta_source()

        # Realizado de cada janela [início, hoje] em paralelo.
        bounds = {jk: meta_engine.janela_bounds(jk, hoje) for jk in JANELAS}
        queries = [(REALIZADO_SQL, (bounds[jk][0], hoje)) for jk in JANELAS]
        results = await gather_queries(queries)

        janelas: dict[str, Any] = {}
        for jk, rows in zip(JANELAS, results):
            realizado = float(rows[0]["valor"]) if rows else 0.0
            prog = meta_engine.progresso_janela(src, jk, realizado, hoje)
            janelas[jk] = meta_engine.to_dict(prog)

        return {
            "gerado_em": datetime.now(timezone.utc).isoformat(),
            "hoje": hoje.isoformat(),
            "meta_fonte": "metas.receita_total",
            "janelas": janelas,
        }

    if nocache:
        return await factory()
    return await cached(key, ttl_seconds=CACHE_TTL_METRICS, factory=factory)
