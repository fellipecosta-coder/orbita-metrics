"""GET /api/v2/receita-live

Agrega 3 fontes sem overlap pra calcular receita realizada por mês:
  - Slack #novas-vendas  → vendas novas (PDA/Mentoria/Aurora direta)
  - Hub.renewals         → renovações + ascensões
  - Eventos.guru_trans   → venda de ingresso individual (B2C)

Por que sem dedup: escopos NÃO se sobrepõem. Renovações não passam pelo Slack,
Slack não tem ingresso individual, Guru não tem mentoria.

Cache: 5 min via Upstash (graceful degrade pra dict in-memory se Upstash off).

Resposta (JSON):
  {
    "now": "...", "mes_atual": "YYYY-MM", "meta_squad_total": 2073891,
    "kpi_mes_atual": {...},
    "historico_mensal": [{"mes":"...", "vendas_novas":..., "renovacoes":..., "ingressos":..., "total":...}],
    "ranking_closers_mes": [{"closer":..., "n":..., "total":...}],
    "breakdown_produto_mes": [{"produto":..., "n":..., "total":...}],
    "parser_health": {...},
    "warnings": [...]
  }

Constraints:
  - Janela default: últimos 13 meses (1º dia do mês corrente -12)
  - Slack: paginação até 12 meses (rate-limit Slack ~50 req/min)
  - Hub/Eventos: 1 request + paginação Postgrest
  - Total: ~5-15s em cold start; ~10ms em cache hit
"""
from __future__ import annotations

import asyncio
import collections
import logging
from datetime import datetime, timezone, date, timedelta
from typing import Any

from fastapi import APIRouter, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS

# Imports do _lib (pacote irmão de _fastapi)
import sys
from pathlib import Path
_API_DIR = Path(__file__).resolve().parent.parent.parent
if str(_API_DIR) not in sys.path:
    sys.path.insert(0, str(_API_DIR))

from _lib.receita.sources.slack import (  # noqa: E402
    fetch_vendas_async,
    parser_health,
    VendaSlack,
)
from _lib.receita.sources.hub import (  # noqa: E402
    fetch_renovacoes,
    RenovacaoHub,
    HubFetchError,
)
from _lib.receita.sources.eventos import (  # noqa: E402
    fetch_transacoes_guru,
    TransacaoGuru,
    EventosFetchError,
)
from _lib.categorias import Categoria, Natureza  # noqa: E402

logger = logging.getLogger(__name__)
router = APIRouter()

# Meta SUPER_META squad total — do config.py do zoho_slack_alerts
META_SQUAD_TOTAL = 2_073_891
META_SQUAD_1 = 1_350_000
META_SQUAD_2 = 724_000


def _first_day_of_month(d: date) -> date:
    return date(d.year, d.month, 1)


def _shift_months(d: date, delta: int) -> date:
    total = d.year * 12 + (d.month - 1) + delta
    y, m0 = divmod(total, 12)
    return date(y, m0 + 1, 1)


async def _safe_fetch(coro, label: str, warnings: list[str]):
    """Wrapper que captura erro de cada fonte sem derrubar o agregado."""
    try:
        return await coro
    except Exception as exc:
        logger.exception(f"[receita-live] {label} falhou")
        warnings.append(f"{label}: {type(exc).__name__}: {str(exc)[:200]}")
        return []


def _normalize_closer(nome: str) -> str:
    """Closer no Slack pode vir como 'Helena Bracco', 'Helena', 'Helena Bracco | <@UID>'.
    Normaliza removendo `:emoji:`, `<@UID>`, espaços extras e canonicaliza variantes.
    """
    if not nome:
        return "(sem closer)"
    import re
    s = re.sub(r":[a-z_-]+:", "", nome)
    s = re.sub(r"<@[A-Z0-9]+>", "", s)
    s = re.sub(r"\|", "", s)
    s = " ".join(s.split()).strip()
    if not s:
        return "(sem closer)"
    # Canonical aliases (apenas casos óbvios)
    aliases = {
        "helena": "Helena Bracco",
        "helena bracco": "Helena Bracco",
        "helena morais bracco": "Helena Bracco",
        "marina": "Marina Rocha",
        "marina rocha": "Marina Rocha",
        "júlia": "Julia Rocha",
        "julia": "Julia Rocha",
        "júlia rocha": "Julia Rocha",
        "julia rocha": "Julia Rocha",
        "joão pedro": "João Pedro Nunes",
        "joão": "João Pedro Nunes",
        "joão pedro nunes": "João Pedro Nunes",
        "joão pedro orbita": "João Pedro Nunes",
        "beatriz kohl": "Beatriz Kohl",
    }
    return aliases.get(s.lower(), s)


def _normalize_produto(p: str | None) -> str:
    if not p:
        return "(sem produto)"
    s = p.strip().upper()
    # Variantes comuns
    mapping = {
        "PDA PRO": "PDA Pro",
        "PDA STARTER": "PDA Starter",
        "AURORA": "Aurora",
        "MENTORIA ANUAL": "Mentoria Anual",
        "MENTORIA SEMESTRAL": "Mentoria Semestral",
        "MENTORIA SEMESTAL": "Mentoria Semestral",  # typo observado
    }
    return mapping.get(s, p.strip())


async def _build_payload() -> dict[str, Any]:
    """Constrói o payload completo do dashboard. Janela = últimos 13 meses."""
    warnings: list[str] = []

    today = date.today()
    mes_atual_iso = today.strftime("%Y-%m")
    inicio_janela = _shift_months(_first_day_of_month(today), -12)
    fim_janela = _shift_months(_first_day_of_month(today), 1) - timedelta(days=1)  # último dia do mês corrente

    oldest_dt = datetime(inicio_janela.year, inicio_janela.month, 1, tzinfo=timezone.utc)
    latest_dt = datetime(fim_janela.year, fim_janela.month, fim_janela.day, 23, 59, 59, tzinfo=timezone.utc)

    # Fetches em paralelo — 3 fontes independentes
    slack_task = _safe_fetch(
        fetch_vendas_async(oldest_dt, latest_dt),
        "slack", warnings,
    )
    hub_task = _safe_fetch(
        fetch_renovacoes(data_de=inicio_janela, data_ate=fim_janela, apenas_completas=True),
        "hub.renewals", warnings,
    )
    eventos_task = _safe_fetch(
        fetch_transacoes_guru(data_de=inicio_janela, data_ate=fim_janela, apenas_aprovadas=True),
        "eventos.guru", warnings,
    )
    vendas_slack, renovacoes, ingressos = await asyncio.gather(slack_task, hub_task, eventos_task)

    # ---- Agregado mensal ----
    mensal: dict[str, dict[str, float | int]] = {}
    def _ensure(mes: str) -> dict:
        if mes not in mensal:
            mensal[mes] = {
                "mes": mes,
                "vendas_novas_n": 0, "vendas_novas_total": 0.0,
                "renovacoes_n": 0, "renovacoes_total": 0.0,
                "ingressos_n": 0, "ingressos_total": 0.0,
                "total": 0.0,
            }
        return mensal[mes]

    for v in vendas_slack:
        if not v.mes: continue
        row = _ensure(v.mes)
        row["vendas_novas_n"] += 1
        row["vendas_novas_total"] += v.montante
        row["total"] += v.montante
    for r in renovacoes:
        if not r.mes: continue
        row = _ensure(r.mes)
        row["renovacoes_n"] += 1
        row["renovacoes_total"] += r.montante
        row["total"] += r.montante
    for g in ingressos:
        if not g.mes: continue
        row = _ensure(g.mes)
        row["ingressos_n"] += 1
        row["ingressos_total"] += g.gross_brl
        row["total"] += g.gross_brl

    # Garantir 13 meses contínuos (mesmo zerados)
    meses_esperados = []
    cur = inicio_janela
    while cur <= fim_janela:
        meses_esperados.append(cur.strftime("%Y-%m"))
        cur = _shift_months(cur, 1)
    for m in meses_esperados:
        _ensure(m)
    historico = [mensal[m] for m in meses_esperados]

    # ---- KPI mês atual ----
    kpi = mensal.get(mes_atual_iso, _ensure(mes_atual_iso))
    pct_meta = round(100 * kpi["total"] / META_SQUAD_TOTAL, 1) if META_SQUAD_TOTAL else 0

    # ---- Ranking closers (mês atual) ----
    closers_agg: dict[str, dict[str, float | int]] = {}
    for v in vendas_slack:
        if v.mes != mes_atual_iso: continue
        canonical = _normalize_closer(v.closer_nome or "")
        row = closers_agg.setdefault(canonical, {"closer": canonical, "n": 0, "total": 0.0})
        row["n"] += 1
        row["total"] += v.montante
    ranking_closers = sorted(closers_agg.values(), key=lambda r: r["total"], reverse=True)

    # ---- Breakdown produto (mês atual) ----
    produto_agg: dict[str, dict[str, float | int]] = {}
    for v in vendas_slack:
        if v.mes != mes_atual_iso: continue
        canonical = _normalize_produto(v.produto)
        row = produto_agg.setdefault(canonical, {"produto": canonical, "n": 0, "total": 0.0})
        row["n"] += 1
        row["total"] += v.montante
    for r in renovacoes:
        if r.mes != mes_atual_iso: continue
        canonical = _normalize_produto(r.produto)
        row = produto_agg.setdefault(canonical, {"produto": canonical, "n": 0, "total": 0.0})
        row["n"] += 1
        row["total"] += r.montante
    breakdown_produto = sorted(produto_agg.values(), key=lambda r: r["total"], reverse=True)

    # ---- Categorias canônicas (mês atual) — §1.1 do levantamento_preprocessamento ----
    # Slack vendas → Aquisicao (Slack = vendas novas via #novas-vendas)
    # Hub renovacoes/ascensoes → Renovacao OU Ascensao (campo .tipo)
    # Eventos ingressos → fora das 3 categorias comerciais (B2C, evento separado)
    cat_buckets: dict[str, dict[str, float | int]] = {
        Categoria.AQUISICAO.value: {"montante": 0.0, "receita": 0.0, "qtd": 0},
        Categoria.ASCENSAO.value: {"montante": 0.0, "receita": 0.0, "qtd": 0},
        Categoria.RENOVACAO.value: {"montante": 0.0, "receita": 0.0, "qtd": 0},
    }
    for v in vendas_slack:
        if v.mes != mes_atual_iso:
            continue
        b = cat_buckets[Categoria.AQUISICAO.value]
        b["montante"] += v.montante
        b["receita"] += v.montante  # Slack já é cash collected
        b["qtd"] = int(b["qtd"]) + 1
    for r in renovacoes:
        if r.mes != mes_atual_iso:
            continue
        tipo = (r.tipo or "").lower()
        cat = Categoria.ASCENSAO.value if "ascen" in tipo else Categoria.RENOVACAO.value
        b = cat_buckets[cat]
        b["montante"] += r.montante
        b["receita"] += r.receita
        b["qtd"] = int(b["qtd"]) + 1

    natureza_buckets = {
        Natureza.NOVO.value: {
            "montante": cat_buckets[Categoria.AQUISICAO.value]["montante"]
                       + cat_buckets[Categoria.ASCENSAO.value]["montante"],
            "receita": cat_buckets[Categoria.AQUISICAO.value]["receita"]
                      + cat_buckets[Categoria.ASCENSAO.value]["receita"],
            "qtd": int(cat_buckets[Categoria.AQUISICAO.value]["qtd"])
                  + int(cat_buckets[Categoria.ASCENSAO.value]["qtd"]),
        },
        Natureza.RECORRENTE.value: {
            "montante": cat_buckets[Categoria.RENOVACAO.value]["montante"],
            "receita": cat_buckets[Categoria.RENOVACAO.value]["receita"],
            "qtd": int(cat_buckets[Categoria.RENOVACAO.value]["qtd"]),
        },
    }

    # ---- Parser health ----
    health = parser_health(vendas_slack)
    if health.get("zoho_deal_id_pct", 100) < 85:
        warnings.append(f"parser_health: zoho_deal_id_pct={health['zoho_deal_id_pct']}% (< 85%, template Slack pode ter mudado)")
    if health.get("montante_nonzero_pct", 100) < 90:
        warnings.append(f"parser_health: montante_nonzero_pct={health['montante_nonzero_pct']}% (< 90%, valores zerados)")

    return {
        "now": datetime.now(timezone.utc).isoformat(),
        "mes_atual": mes_atual_iso,
        "janela": {
            "inicio": inicio_janela.isoformat(),
            "fim": fim_janela.isoformat(),
            "meses": meses_esperados,
        },
        "meta_squad_total": META_SQUAD_TOTAL,
        "meta_squad_1": META_SQUAD_1,
        "meta_squad_2": META_SQUAD_2,
        "kpi_mes_atual": {
            "mes": mes_atual_iso,
            "total": kpi["total"],
            "vendas_novas_n": kpi["vendas_novas_n"],
            "vendas_novas_total": kpi["vendas_novas_total"],
            "renovacoes_n": kpi["renovacoes_n"],
            "renovacoes_total": kpi["renovacoes_total"],
            "ingressos_n": kpi["ingressos_n"],
            "ingressos_total": kpi["ingressos_total"],
            "pct_meta_squad_total": pct_meta,
            "delta_meta": kpi["total"] - META_SQUAD_TOTAL,
        },
        "historico_mensal": historico,
        "ranking_closers_mes": ranking_closers,
        "breakdown_produto_mes": breakdown_produto,
        # Categorias canônicas + lente Novo×Recorrente (decisões #1, #8, #12)
        "categorias_mes": cat_buckets,
        "natureza_mes": natureza_buckets,
        "parser_health": health,
        "fontes": {
            "vendas_novas": "Slack #novas-vendas (parser v2)",
            "renovacoes":   "Hub Trilha renewals (status=completa)",
            "ingressos":    "Órbita Eventos guru_transactions (status=approved)",
        },
        "warnings": warnings,
        "stats": {
            "vendas_slack_total":     len(vendas_slack),
            "renovacoes_total":       len(renovacoes),
            "ingressos_total":        len(ingressos),
        },
    }


@router.get("/receita-live")
async def receita_live(
    nocache: bool = Query(False, description="Bypass cache (dev/debug)"),
) -> dict[str, Any]:
    key = make_key("receita-live", v="1")
    if nocache:
        return await _build_payload()
    return await cached(key, CACHE_TTL_METRICS, _build_payload)
