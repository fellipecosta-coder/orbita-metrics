"""GET /api/v2/aquisicao-global?periodo=mtd

Equivalente ao /api/aquisicao_global do Next.js, mas:
- 7 queries em paralelo (asyncio.gather) → ~3-5x mais rápido
- Read-through cache (Upstash, TTL 5min) → 2ª request servida em ~10ms
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS, RECEITA_WHERE_BASE
from ..db import fetch, gather_queries
from ..util.periods import (
    Period,
    PeriodKey,
    previous_period,
    resolve_period,
    yoy_period,
)
from api._lib.categorias import (
    Categoria,
    Natureza,
    atribuicao_sql_case,
    categoria_sql_case,
    closers_aquisicao_sql_list,
    natureza_de,
)
from api._lib.meta_anual import META_ANUAL_DEFAULT, progresso_meta, to_dict

router = APIRouter()


def _where_range(p: Period) -> str:
    return (
        f"{RECEITA_WHERE_BASE} "
        f"AND data_referencia_fechamento_date >= '{p.start.isoformat()}' "
        f"AND data_referencia_fechamento_date <= '{p.end.isoformat()}'"
    )


async def _resolve_meta(start_iso: str) -> float | None:
    """Resolve meta de receita_total pro mês do start (fallback trimestral / 3)."""
    from datetime import date
    d = date.fromisoformat(start_iso)
    rows = await fetch(
        "SELECT valor FROM metas WHERE metric='receita_total' AND periodo='mensal' "
        "AND ano=$1 AND mes=$2 LIMIT 1",
        d.year, d.month,
    )
    if rows:
        return float(rows[0]["valor"])
    trimestre = (d.month - 1) // 3 + 1
    rows = await fetch(
        "SELECT valor FROM metas WHERE metric='receita_total' AND periodo='trimestral' "
        "AND ano=$1 AND trimestre=$2 LIMIT 1",
        d.year, trimestre,
    )
    if rows:
        return float(rows[0]["valor"]) / 3
    return None


async def _resolve_meta_comercial(start_iso: str) -> float | None:
    """Meta do Comercial (CRO) — receita_comercial mensal. Sem fallback trimestral."""
    from datetime import date
    d = date.fromisoformat(start_iso)
    rows = await fetch(
        "SELECT valor FROM metas WHERE metric='receita_comercial' AND periodo='mensal' "
        "AND ano=$1 AND mes=$2 LIMIT 1",
        d.year, d.month,
    )
    return float(rows[0]["valor"]) if rows else None


async def _build_payload(periodo: PeriodKey) -> dict[str, Any]:
    period = resolve_period(periodo)
    prev = previous_period(period)
    yoy = yoy_period(period)
    pstart = period.start.isoformat()
    pend = period.end.isoformat()
    prev_start = prev.start.isoformat()
    prev_end = prev.end.isoformat()
    where_curr = _where_range(period)
    where_prev = _where_range(prev)
    where_yoy = _where_range(yoy)
    # Janela últimos 30 dias pra sparkline diária (sempre, independente do periodo)
    from datetime import date as _date, timedelta as _td
    spark_end = period.end
    spark_start = max(spark_end - _td(days=29), period.start - _td(days=30))

    # 7 queries em paralelo — mata o gargalo do Next.js sequencial
    queries: list[tuple[str, tuple[Any, ...]]] = [
        # 0: by_type (atual)
        (
            f"SELECT tipo_venda, COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS valor, "
            f"COALESCE(SUM(receita),0) AS cash FROM hub WHERE {where_curr} "
            f"GROUP BY tipo_venda ORDER BY 3 DESC",
            (),
        ),
        # 1: by_produto
        (
            f"SELECT produto, COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS valor, "
            f"COALESCE(SUM(receita),0) AS cash FROM hub WHERE {where_curr} "
            f"AND produto IS NOT NULL AND produto <> '' GROUP BY produto ORDER BY 3 DESC",
            (),
        ),
        # 2: by_closer (top 10) — nao dropa orfaos: agrupa nulo/vazio em 'Não atribuído'
        (
            f"SELECT COALESCE(NULLIF(btrim(closer), ''), 'Não atribuído') AS closer, "
            f"COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS valor FROM hub "
            f"WHERE {where_curr} "
            f"GROUP BY 1 ORDER BY 3 DESC NULLS LAST LIMIT 10",
            (),
        ),
        # 3: by_source
        (
            f"SELECT source_table, COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS valor "
            f"FROM hub WHERE {where_curr} GROUP BY source_table ORDER BY 3 DESC",
            (),
        ),
        # 4: cash_collected + ticket_medio_nova
        (
            f"SELECT COALESCE(SUM(receita),0) AS cash_collected, "
            f"COALESCE(SUM(valor) FILTER (WHERE tipo_venda='Nova') / NULLIF(COUNT(*) "
            f"FILTER (WHERE tipo_venda='Nova'),0),0) AS ticket_medio_nova, "
            f"COUNT(*) FILTER (WHERE tipo_venda='Nova') AS qtd_novas FROM hub "
            f"WHERE {where_curr}",
            (),
        ),
        # 5: total período anterior
        (
            f"SELECT COALESCE(SUM(valor),0) AS valor FROM hub WHERE {where_prev}",
            (),
        ),
        # 6: agregado por CATEGORIA canônica (Aquisicao/Renovacao/Ascensao/Outros)
        # CASE WHEN derivado de api._lib.categorias.TIPOS_VENDA — fonte única
        # de verdade pra mapeamento tipo_venda → categoria.
        (
            f"SELECT ({categoria_sql_case('tipo_venda')}) AS categoria, "
            f"COUNT(*) AS qtd, "
            f"COALESCE(SUM(valor),0) AS montante, "
            f"COALESCE(SUM(receita),0) AS receita "
            f"FROM hub WHERE {where_curr} GROUP BY 1",
            (),
        ),
        # 7: ingressos
        (
            f"SELECT COALESCE(SUM(quantidade),0)::int AS qtd, "
            f"COALESCE(SUM(valor * quantidade),0) AS montante FROM eventos_compradores "
            f"WHERE duplicado = false AND data_compra >= '{pstart}' "
            f"AND data_compra <= '{pend} 23:59:59'",
            (),
        ),
        # 8: spend de ads no período (CAC)
        (
            f"SELECT COALESCE(SUM(valor_usado_brl),0) AS spend FROM trafego "
            f"WHERE dia >= '{pstart}' AND dia <= '{pend}'",
            (),
        ),
        # 9: forecast 30d pre-computado
        (
            "SELECT COALESCE(SUM(point_estimate),0) AS point, "
            "COALESCE(SUM(lower_bound),0) AS lower, "
            "COALESCE(SUM(upper_bound),0) AS upper, "
            "MAX(model) AS model, COUNT(*)::int AS days FROM forecasts "
            "WHERE metric='receita_total' AND horizon_days=30 "
            "AND forecast_for_date >= CURRENT_DATE "
            "AND forecast_for_date <= CURRENT_DATE + INTERVAL '30 days'",
            (),
        ),
        # 10: atribuicao de Aquisicao — allowlist do roster (api._lib.roster).
        # sem_closer_col=None pq a view hub nao expoe essa coluna ainda;
        # validamos so contra closer IN (4 nomes) IS NULL / vazio.
        (
            f"SELECT ({atribuicao_sql_case(closer_col='closer')}) AS atribuicao, "
            f"COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS montante "
            f"FROM hub WHERE {where_curr} "
            f"AND ({categoria_sql_case('tipo_venda')}) = '{Categoria.AQUISICAO.value}' "
            f"GROUP BY 1",
            (),
        ),
        # 11: realizado YTD do ano corrente — alimenta aba Meta (§13).
        # Sempre do ano atual independente do `periodo` filtro do endpoint,
        # pois a meta é anual.
        (
            f"SELECT COALESCE(SUM(valor),0) AS realizado_ytd "
            f"FROM hub WHERE {RECEITA_WHERE_BASE} "
            f"AND EXTRACT(YEAR FROM data_referencia_fechamento_date) = EXTRACT(YEAR FROM CURRENT_DATE) "
            f"AND data_referencia_fechamento_date <= CURRENT_DATE",
            (),
        ),
        # 12: YoY — mesmo período ano anterior (spec §12.3 comparação).
        # Permite responder "estamos crescendo vs ano passado?".
        (
            f"SELECT COALESCE(SUM(valor),0) AS total_yoy, "
            f"COUNT(*) AS qtd_yoy, "
            f"({categoria_sql_case('tipo_venda')}) AS categoria, "
            f"COALESCE(SUM(valor) FILTER (WHERE 1=1),0) AS por_cat "
            f"FROM hub WHERE {where_yoy} GROUP BY 3",
            (),
        ),
        # 13: Tendência diária (sparkline 30 dias). Faturamento por dia.
        (
            f"SELECT to_char(data_referencia_fechamento_date,'YYYY-MM-DD') AS dia, "
            f"COALESCE(SUM(valor),0) AS montante, "
            f"COUNT(*) AS qtd "
            f"FROM hub WHERE {RECEITA_WHERE_BASE} "
            f"AND data_referencia_fechamento_date >= '{spark_start.isoformat()}' "
            f"AND data_referencia_fechamento_date <= '{spark_end.isoformat()}' "
            f"GROUP BY 1 ORDER BY 1",
            (),
        ),
        # 14: Funil snippet — métricas do CFO (§14) limitadas ao período.
        # Não duplica /api/v2/marketing — expõe só CAC, %Cash, ciclos.
        (
            f"SELECT "
            f"(SELECT COALESCE(SUM(valor_usado_brl),0) FROM trafego "
            f"  WHERE dia >= '{pstart}' AND dia <= '{pend}')::numeric AS spend, "
            f"(SELECT COUNT(*) FROM leads WHERE data >= '{pstart}' AND data <= '{pend}')::int AS leads, "
            f"(SELECT COUNT(*) FROM leads WHERE data >= '{pstart}' AND data <= '{pend}' "
            f"  AND score_lead IN ('Qualificado','Muito Qualificado'))::int AS mqls, "
            f"(SELECT COUNT(*) FROM agendamentos WHERE data_agendamento >= '{pstart}' "
            f"  AND data_agendamento <= '{pend}')::int AS agendamentos, "
            f"(SELECT COUNT(*) FROM vendas WHERE data_fechamento >= '{pstart}' "
            f"  AND data_fechamento <= '{pend}')::int AS vendas_qtd, "
            f"(SELECT COALESCE(SUM(receita),0) FROM vendas WHERE data_fechamento >= '{pstart}' "
            f"  AND data_fechamento <= '{pend}')::numeric AS cash, "
            f"(SELECT COALESCE(SUM(montante),0) FROM vendas WHERE data_fechamento >= '{pstart}' "
            f"  AND data_fechamento <= '{pend}')::numeric AS nova_receita",
            (),
        ),
        # 15: categorias do período anterior — delta % por categoria.
        (
            f"SELECT ({categoria_sql_case('tipo_venda')}) AS categoria, "
            f"COALESCE(SUM(valor),0) AS montante "
            f"FROM hub WHERE {where_prev} GROUP BY 1",
            (),
        ),
        # 16: by_forma_pagamento (top métodos de pagamento)
        (
            f"SELECT COALESCE(NULLIF(TRIM(forma_pagamento), ''), 'Não informado') AS forma, "
            f"COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS valor, "
            f"COALESCE(SUM(receita),0) AS cash "
            f"FROM hub WHERE {where_curr} "
            f"GROUP BY 1 ORDER BY 3 DESC LIMIT 10",
            (),
        ),
        # 17: by_closer_nova — quebra por closer SOMENTE vendas novas (aba CRO).
        # Apenas os 4 closers do roster de Aquisição contam; CS (guardiãs)/ex-closers/
        # institucional ('Órbita Suporte')/mention Slack crua viram 'Não atribuído'
        # (decisão #4 do spec; reconcilia com a meta de Aquisição). Match por
        # f_unaccent_lower casa com a hub canônica.
        (
            f"SELECT CASE WHEN f_unaccent_lower(btrim(closer)) IN {closers_aquisicao_sql_list()} "
            f"THEN closer ELSE 'Não atribuído' END AS closer, "
            f"COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS valor FROM hub "
            f"WHERE {where_curr} AND tipo_venda IN ('Nova','Nova venda') "
            f"GROUP BY 1 ORDER BY 3 DESC NULLS LAST LIMIT 12",
            (),
        ),
    ]

    # Meta tem que ir em paralelo também — mas usa fetch direto (não é via gather)
    results, meta, meta_comercial = await _gather_with_meta(queries, pstart)

    by_type = [
        {"tipo_venda": r["tipo_venda"], "qtd": r["qtd"],
         "valor": float(r["valor"]), "cash": float(r["cash"])}
        for r in results[0]
    ]
    by_produto = [
        {"produto": r["produto"], "qtd": r["qtd"],
         "valor": float(r["valor"]), "cash": float(r["cash"])}
        for r in results[1]
    ]
    by_closer = [
        {"closer": r["closer"], "qtd": r["qtd"], "valor": float(r["valor"])}
        for r in results[2]
    ]
    by_closer_nova = [
        {"closer": r["closer"], "qtd": r["qtd"], "valor": float(r["valor"])}
        for r in results[-1]  # query #17 (anexada ao final da lista)
    ]
    by_source = [
        {"source_table": r["source_table"], "qtd": r["qtd"], "valor": float(r["valor"])}
        for r in results[3]
    ]
    by_forma_pagamento = [
        {"forma": r["forma"], "qtd": r["qtd"],
         "valor": float(r["valor"]), "cash": float(r["cash"])}
        for r in results[16]
    ]
    cash_row = results[4][0] if results[4] else None
    cash_collected = float(cash_row["cash_collected"]) if cash_row else 0
    ticket_medio_nova = float(cash_row["ticket_medio_nova"]) if cash_row else 0
    prev_row = results[5][0] if results[5] else None
    total_anterior = float(prev_row["valor"]) if prev_row else 0

    # Métricas fundamentais — agora por categoria canônica.
    # Backward compat: também emitimos os nomes legados (vendas_novas, etc.)
    # pro frontend não quebrar durante a migração.
    cat_agg = {r["categoria"]: r for r in results[6]}

    def _build_cat(cat: str) -> dict[str, float | int]:
        r = cat_agg.get(cat)
        qtd = int(r["qtd"]) if r else 0
        montante = float(r["montante"]) if r else 0
        receita = float(r["receita"]) if r else 0
        return {
            "qtd": qtd,
            "montante": montante,
            "receita": receita,
            "ticket_medio": montante / qtd if qtd > 0 else 0,
        }

    aquisicao = _build_cat(Categoria.AQUISICAO.value)
    ascensao = _build_cat(Categoria.ASCENSAO.value)
    renovacao = _build_cat(Categoria.RENOVACAO.value)

    # Aliases legados (DEPRECADO — remover quando frontend migrar pra categorias)
    vendas_novas = aquisicao
    ascensoes = ascensao
    renovacoes = renovacao

    ing_row = results[7][0] if results[7] else None
    ing_qtd = int(ing_row["qtd"]) if ing_row else 0
    ing_montante = float(ing_row["montante"]) if ing_row else 0
    ingressos = {
        "qtd": ing_qtd,
        "montante": ing_montante,
        "receita": ing_montante,
        "ticket_medio": ing_montante / ing_qtd if ing_qtd > 0 else 0,
    }

    spend_row = results[8][0] if results[8] else None
    spend_total = float(spend_row["spend"]) if spend_row else 0
    total_clientes = int(renovacoes["qtd"]) + int(vendas_novas["qtd"]) + \
                     int(ascensoes["qtd"]) + ingressos["qtd"]
    cac_global = spend_total / total_clientes if total_clientes > 0 else None
    cac_vendas_novas = (
        spend_total / int(vendas_novas["qtd"]) if vendas_novas["qtd"] else None
    )
    cac_renovacoes = (
        spend_total / int(renovacoes["qtd"]) if renovacoes["qtd"] else None
    )

    # Atribuição de Aquisição (Anexo A do spec_pipeline_preprocessamento.md v1.0)
    # — splits Aquisição em atribuida (4 closers do roster) × nao_atribuida.
    atribuicao_split: dict[str, dict[str, float | int]] = {
        "atribuida": {"qtd": 0, "montante": 0.0},
        "nao_atribuida": {"qtd": 0, "montante": 0.0},
    }
    for r in results[10]:
        key = r["atribuicao"]
        if key not in atribuicao_split:
            continue
        atribuicao_split[key]["qtd"] = int(r["qtd"])
        atribuicao_split[key]["montante"] = float(r["montante"])

    # Aba Meta (§13) — progresso anual contra 60M (decisão #5).
    ytd_row = results[11][0] if results[11] else None
    realizado_ytd = float(ytd_row["realizado_ytd"]) if ytd_row else 0.0
    meta_progresso = to_dict(progresso_meta(realizado_ytd, meta_anual=META_ANUAL_DEFAULT))

    # YoY (§12.3) — mesmo período ano anterior
    yoy_rows = results[12] or []
    yoy_total = sum(float(r.get("por_cat") or r.get("total_yoy") or 0) for r in yoy_rows)
    yoy_por_categoria = {Categoria.AQUISICAO.value: 0.0, Categoria.ASCENSAO.value: 0.0, Categoria.RENOVACAO.value: 0.0}
    for r in yoy_rows:
        c = r.get("categoria")
        if c in yoy_por_categoria:
            yoy_por_categoria[c] = float(r.get("por_cat") or r.get("total_yoy") or 0)
    # yoy_delta_pct depende de `total` (definido ~L416) — calculado lá embaixo.

    # Tendência diária (sparkline 30d)
    daily_trend = [
        {
            "dia": r["dia"],
            "montante": float(r["montante"]),
            "qtd": int(r["qtd"]),
        }
        for r in (results[13] or [])
    ]

    # Funil snippet (§14)
    f_row = results[14][0] if results[14] else None
    funil_snippet: dict[str, float | int | None] = {
        "spend": 0.0, "leads": 0, "mqls": 0, "agendamentos": 0,
        "vendas_qtd": 0, "cash": 0.0, "nova_receita": 0.0,
        "cac": None, "pct_cash_collected": None,
        "tx_leads_mql": None, "tx_venda_ag": None,
    }
    if f_row:
        spend_f = float(f_row["spend"])
        leads_f = int(f_row["leads"])
        mqls_f = int(f_row["mqls"])
        agend_f = int(f_row["agendamentos"])
        vendas_f = int(f_row["vendas_qtd"])
        cash_f = float(f_row["cash"])
        nr_f = float(f_row["nova_receita"])
        funil_snippet.update({
            "spend": spend_f,
            "leads": leads_f,
            "mqls": mqls_f,
            "agendamentos": agend_f,
            "vendas_qtd": vendas_f,
            "cash": cash_f,
            "nova_receita": nr_f,
            "cac": (spend_f / vendas_f) if vendas_f > 0 else None,
            "pct_cash_collected": (cash_f / nr_f) if nr_f > 0 else None,
            "tx_leads_mql": (mqls_f / leads_f) if leads_f > 0 else None,
            "tx_venda_ag": (vendas_f / agend_f) if agend_f > 0 else None,
        })

    # Delta % por categoria vs período anterior
    cat_prev_map: dict[str, float] = {}
    for r in (results[15] or []):
        cat_prev_map[r["categoria"]] = float(r["montante"])
    for cat_key in (Categoria.AQUISICAO.value, Categoria.ASCENSAO.value, Categoria.RENOVACAO.value):
        atual_m = float(cat_agg.get(cat_key, {"montante": 0}).get("montante", 0)) if isinstance(cat_agg, dict) else 0
        # Mais simples: derivar de `aquisicao/ascensao/renovacao` já buildados
        pass
    # Anexar delta por categoria nos dicts ja montados
    for cat_dict, cat_key in [(aquisicao, Categoria.AQUISICAO.value),
                              (ascensao, Categoria.ASCENSAO.value),
                              (renovacao, Categoria.RENOVACAO.value)]:
        anterior = cat_prev_map.get(cat_key, 0.0)
        atual_m = float(cat_dict.get("montante", 0))
        cat_dict["montante_anterior"] = anterior
        cat_dict["delta_pct"] = (atual_m - anterior) / anterior if anterior > 0 else None

    fc_row = results[9][0] if results[9] else None
    forecast_30d = None
    if fc_row and int(fc_row["days"]) > 0:
        forecast_30d = {
            "point": float(fc_row["point"]),
            "lower": float(fc_row["lower"]),
            "upper": float(fc_row["upper"]),
            "model": fc_row["model"],
            "days": int(fc_row["days"]),
        }

    total = sum(r["valor"] for r in by_type)
    delta_pct = (total - total_anterior) / total_anterior if total_anterior > 0 else None
    meta_pct = total / meta if meta and meta > 0 else None
    # YoY (§12.3) — agora que `total` existe (yoy_total veio do bloco lá em cima).
    yoy_delta_pct = (total - yoy_total) / yoy_total if yoy_total > 0 else None

    # dias úteis restantes do mês (só mtd/this_month)
    dias_restantes: int | None = None
    if periodo in ("mtd", "this_month"):
        from datetime import date, timedelta
        hoje = date.today()
        fim_mes = (date(hoje.year + (hoje.month // 12), (hoje.month % 12) + 1, 1)
                   - timedelta(days=1))
        d = hoje + timedelta(days=1)
        count = 0
        while d <= fim_mes:
            if d.weekday() < 5:  # 0..4 = seg..sex
                count += 1
            d += timedelta(days=1)
        dias_restantes = count

    run_rate = None
    if meta and dias_restantes and dias_restantes > 0:
        run_rate = (meta - total) / dias_restantes

    # Corte Novo × Recorrente (decisão #12 do doc)
    # NOVO = Aquisicao + Ascensao · RECORRENTE = Renovacao
    natureza_split = {
        Natureza.NOVO.value: {
            "montante": aquisicao["montante"] + ascensao["montante"],
            "receita": aquisicao["receita"] + ascensao["receita"],
            "qtd": int(aquisicao["qtd"]) + int(ascensao["qtd"]),
        },
        Natureza.RECORRENTE.value: {
            "montante": renovacao["montante"],
            "receita": renovacao["receita"],
            "qtd": int(renovacao["qtd"]),
        },
    }

    return {
        "period": period.to_iso(),
        "previous_period": prev.to_iso(),
        "total": total,
        "total_anterior": total_anterior,
        "delta_pct": delta_pct,
        "meta": meta,
        "meta_pct": meta_pct,
        "meta_comercial": meta_comercial,
        "dias_restantes": dias_restantes,
        "run_rate": run_rate,
        "cash_collected": cash_collected,
        "ticket_medio_nova": ticket_medio_nova,
        "forecast_30d": forecast_30d,
        "by_type": by_type,
        "by_produto": by_produto,
        "by_closer": by_closer,
        "by_closer_nova": by_closer_nova,
        "by_source": by_source,
        "by_forma_pagamento": by_forma_pagamento,
        # Categorias canônicas (NOVO — preferir sobre metricas_fundamentais.vendas_novas)
        "categorias": {
            Categoria.AQUISICAO.value: aquisicao,
            Categoria.ASCENSAO.value: ascensao,
            Categoria.RENOVACAO.value: renovacao,
        },
        # Corte Novo × Recorrente (decisão #12)
        "natureza": natureza_split,
        # Atribuição da Aquisição contra allowlist do roster (spec Anexo A).
        # `nao_atribuida` = vendas com closer fora dos 4 nomes oficiais. Não
        # descartar — sinaliza backlog 2026 pra investigação.
        "atribuicao_aquisicao": atribuicao_split,
        # Aba Meta (§13) — progresso anual contra a meta de R$ 60M.
        # Sempre do ano corrente, independente do `periodo` filtro.
        "meta_progresso": meta_progresso,
        # YoY (§12.3) — comparação com mesmo período ano anterior
        "yoy": {
            "period": yoy.to_iso(),
            "total": yoy_total,
            "delta_pct": yoy_delta_pct,
            "por_categoria": yoy_por_categoria,
        },
        # Tendência diária (últimos 30 dias) — pra sparkline
        "daily_trend": daily_trend,
        # Snippet do funil CFO (§14) — versão resumida do /api/v2/marketing
        "funil_snippet": funil_snippet,
        "metricas_fundamentais": {
            # DEPRECADO — alias dos nomes legados. Frontend deve migrar pra `categorias`.
            "renovacoes": renovacoes,
            "vendas_novas": vendas_novas,
            "ascensoes": ascensoes,
            "ingressos": ingressos,
            "cac": {
                "global": {
                    "valor": cac_global,
                    "total_clientes": total_clientes,
                    "spend": spend_total,
                },
                "vendas_novas": {
                    "valor": cac_vendas_novas,
                    "qtd": int(vendas_novas["qtd"]),
                    "spend": spend_total,
                },
                "renovacoes": {
                    "valor": cac_renovacoes,
                    "qtd": int(renovacoes["qtd"]),
                    "spend": spend_total,
                },
            },
        },
    }


async def _gather_with_meta(
    queries: list[tuple[str, tuple[Any, ...]]],
    start_iso: str,
) -> tuple[list[list[Any]], float | None, float | None]:
    """Roda gather_queries + metas (total e comercial) em paralelo."""
    import asyncio
    rows_task = asyncio.create_task(gather_queries(queries))
    meta_task = asyncio.create_task(_resolve_meta(start_iso))
    meta_com_task = asyncio.create_task(_resolve_meta_comercial(start_iso))
    rows, meta, meta_com = await asyncio.gather(rows_task, meta_task, meta_com_task)
    return rows, meta, meta_com


@router.get("/aquisicao-global")
async def aquisicao_global(periodo: PeriodKey = Query("mtd")):
    key = make_key("aquisicao", periodo=periodo)
    return await cached(
        key,
        ttl_seconds=CACHE_TTL_METRICS,
        factory=lambda: _build_payload(periodo),
    )
