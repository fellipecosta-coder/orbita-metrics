"""GET /api/v2/marketing?periodo=mtd

Equivalente ao /api/marketing do Next.js, com queries paralelas + cache.
"""
from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Query

from ..cache import cached, make_key
from ..config import CACHE_TTL_METRICS
from ..db import gather_queries
from ..util.periods import (
    Period,
    PeriodKey,
    previous_period,
    resolve_period,
)

router = APIRouter()

# Score de lead considerado MQL (mesmo critério do funil).
_MQL_SCORES = "('Qualificado','Muito Qualificado')"


def _canal_de(nome: str | None) -> str:
    """Mapeia nome_campanha (trafego) → canal de mídia.

    Heurística por palavra-chave: o tráfego não traz um campo de canal, então
    derivamos do nome da campanha. Campanhas sem match viram 'Outros'.
    """
    n = (nome or "").lower()
    if any(x in n for x in ("instagram", "insta", " ig", "ig ", "ig_", "stories", "reels")):
        return "Instagram"
    if any(x in n for x in ("meta", "facebook", "fb ", "fb_", "retarget", "remarket")):
        return "Meta"
    if "youtube" in n or "yt " in n or "yt_" in n:
        return "YouTube"
    if any(x in n for x in ("pmax", "performance max", "p-max")):
        return "Google PMax"
    if any(x in n for x in ("google", "search", "gads", "g-ads", "display", "demand")):
        return "Google"
    if "tiktok" in n or "tik tok" in n:
        return "TikTok"
    if any(x in n for x in ("influ", "parceria", "indica", "afiliad")):
        return "Parcerias"
    return "Outros"


def _quality_band(mql_rate: float | None) -> str:
    """Banda de qualidade a partir da MQL rate (mesma régua do protótipo)."""
    if mql_rate is None:
        return "indef"
    if mql_rate >= 0.50:
        return "alto"
    if mql_rate >= 0.38:
        return "medio"
    return "baixo"


def _months_back(end_date, n: int) -> str:
    """Primeiro dia do mês `n` meses antes de `end_date` (ISO)."""
    y, m = end_date.year, end_date.month
    total = (y * 12 + (m - 1)) - n
    ny, nm = divmod(total, 12)
    return f"{ny:04d}-{nm + 1:02d}-01"


async def _build_payload(periodo: PeriodKey) -> dict[str, Any]:
    period = resolve_period(periodo)
    prev = previous_period(period)
    pstart = period.start.isoformat()
    pend = period.end.isoformat()
    prev_start = prev.start.isoformat()
    prev_end = prev.end.isoformat()
    # Janela de 12 meses (séries mensais), ancorada no fim do período.
    m12_start = _months_back(period.end, 11)

    queries: list[tuple[str, tuple[Any, ...]]] = [
        # 0: spend + leads pagos + impressões + cliques (trafego pago)
        (
            f"SELECT COALESCE(SUM(valor_usado_brl),0) AS spend, "
            f"COALESCE(SUM(leads),0) AS leads, COALESCE(SUM(impressoes),0) AS impressoes, "
            f"COALESCE(SUM(cliques_link),0) AS cliques FROM trafego "
            f"WHERE dia >= '{pstart}' AND dia <= '{pend}'",
            (),
        ),
        # 1: período anterior
        (
            f"SELECT COALESCE(SUM(valor_usado_brl),0) AS spend, "
            f"COALESCE(SUM(leads),0) AS leads FROM trafego "
            f"WHERE dia >= '{prev_start}' AND dia <= '{prev_end}'",
            (),
        ),
        # 2: total leads (todos canais) + vendas no período
        (
            f"SELECT (SELECT COUNT(*) FROM leads WHERE data >= '{pstart}' AND data <= '{pend}')::int AS total_leads, "
            f"(SELECT COUNT(*) FROM leads WHERE data >= '{pstart}' AND data <= '{pend}' "
            f"AND score_lead IN ('Qualificado','Muito Qualificado'))::int AS mqls, "
            f"(SELECT COUNT(*) FROM agendamentos WHERE data_agendamento >= '{pstart}' AND data_agendamento <= '{pend}')::int AS agendamentos, "
            f"(SELECT COUNT(*) FROM vendas WHERE data_fechamento >= '{pstart}' AND data_fechamento <= '{pend}')::int AS vendas_qtd, "
            f"(SELECT COALESCE(SUM(receita),0) FROM vendas WHERE data_fechamento >= '{pstart}' AND data_fechamento <= '{pend}')::numeric AS vendas_receita, "
            f"(SELECT COALESCE(SUM(montante),0) FROM vendas WHERE data_fechamento >= '{pstart}' AND data_fechamento <= '{pend}')::numeric AS vendas_montante",
            (),
        ),
        # 3: daily series spend + leads
        (
            f"SELECT to_char(dia,'YYYY-MM-DD') AS dia, COALESCE(SUM(valor_usado_brl),0) AS spend, "
            f"COALESCE(SUM(leads),0) AS leads FROM trafego WHERE dia >= '{pstart}' AND dia <= '{pend}' "
            f"GROUP BY dia ORDER BY dia",
            (),
        ),
        # 4: top 10 campanhas
        (
            f"SELECT nome_campanha, COALESCE(SUM(valor_usado_brl),0) AS spend, "
            f"COALESCE(SUM(leads),0) AS leads, COALESCE(SUM(cliques_link),0) AS cliques "
            f"FROM trafego WHERE dia >= '{pstart}' AND dia <= '{pend}' AND valor_usado_brl > 0 "
            f"GROUP BY nome_campanha ORDER BY 2 DESC LIMIT 10",
            (),
        ),
        # 5: origem dos leads (utm_source)
        (
            f"SELECT COALESCE(NULLIF(lower(trim(utm_source)),''),'orgânico/direto') AS source, "
            f"COUNT(*)::int AS qtd FROM leads WHERE data >= '{pstart}' AND data <= '{pend}' "
            f"GROUP BY 1 ORDER BY 2 DESC LIMIT 8",
            (),
        ),
        # 6: cash collected (Receita) + nova receita (Montante) — pra %CashC
        # do modelo CFO §14.1: %CashC = Cash collected / Nova receita
        (
            f"SELECT COALESCE(SUM(receita),0) AS cash, "
            f"COALESCE(SUM(montante),0) AS nova_receita "
            f"FROM vendas WHERE data_fechamento >= '{pstart}' AND data_fechamento <= '{pend}'",
            (),
        ),
        # 7: ciclo médio Lead→Venda (dias corridos) e Agendamento→Venda.
        # Usa LEFT JOIN por telefone/lead_id pra casar vendas a leads e
        # agendamentos do MESMO período. Robusto a NULL via NULLIF.
        (
            f"SELECT "
            f"AVG(EXTRACT(EPOCH FROM (v.data_fechamento - l.data)) / 86400)::numeric "
            f"  FILTER (WHERE l.data IS NOT NULL AND v.data_fechamento >= l.data) "
            f"  AS ciclo_lead_venda_dias, "
            f"AVG(EXTRACT(EPOCH FROM (v.data_fechamento - a.data_agendamento)) / 86400)::numeric "
            f"  FILTER (WHERE a.data_agendamento IS NOT NULL AND v.data_fechamento >= a.data_agendamento) "
            f"  AS ciclo_ag_venda_dias "
            f"FROM vendas v "
            f"LEFT JOIN leads l ON lower(trim(l.telefone)) = lower(trim(v.telefone)) "
            f"LEFT JOIN agendamentos a ON lower(trim(a.telefone)) = lower(trim(v.telefone)) "
            f"WHERE v.data_fechamento >= '{pstart}' AND v.data_fechamento <= '{pend}'",
            (),
        ),
        # 8: Receita por canal (utm_medium do modelo CFO §14.2)
        # Mapeia para {cpc, email, paid, social} — outros viram 'outros'.
        (
            f"SELECT "
            f"CASE lower(trim(COALESCE(utm_medium,''))) "
            f"  WHEN 'cpc' THEN 'cpc' "
            f"  WHEN 'email' THEN 'email' "
            f"  WHEN 'paid' THEN 'paid' "
            f"  WHEN 'social' THEN 'social' "
            f"  WHEN '' THEN 'organico_direto' "
            f"  ELSE 'outros' "
            f"END AS canal, "
            f"COUNT(*)::int AS leads, "
            f"COUNT(*) FILTER (WHERE score_lead IN ('Qualificado','Muito Qualificado'))::int AS mqls "
            f"FROM leads WHERE data >= '{pstart}' AND data <= '{pend}' GROUP BY 1",
            (),
        ),
        # 9: série mensal de tráfego pago (12 meses) — leads pagos + spend/mês
        (
            f"SELECT to_char(date_trunc('month',dia),'YYYY-MM') AS mes, "
            f"COALESCE(SUM(leads),0) AS leads_pagos, "
            f"COALESCE(SUM(valor_usado_brl),0) AS spend "
            f"FROM trafego WHERE dia >= '{m12_start}' AND dia <= '{pend}' "
            f"GROUP BY 1 ORDER BY 1",
            (),
        ),
        # 10: série mensal de leads totais (todos os canais) — 12 meses
        (
            f"SELECT to_char(date_trunc('month',data),'YYYY-MM') AS mes, "
            f"COUNT(*)::int AS total "
            f"FROM leads WHERE data >= '{m12_start}' AND data <= '{pend}' "
            f"GROUP BY 1 ORDER BY 1",
            (),
        ),
        # 11: tráfego pago agregado por campanha (todas, p/ mapear em canais)
        (
            f"SELECT nome_campanha, COALESCE(SUM(valor_usado_brl),0) AS spend, "
            f"COALESCE(SUM(leads),0) AS leads, COALESCE(SUM(impressoes),0) AS impressoes, "
            f"COALESCE(SUM(cliques_link),0) AS cliques "
            f"FROM trafego WHERE dia >= '{pstart}' AND dia <= '{pend}' AND valor_usado_brl > 0 "
            f"GROUP BY nome_campanha",
            (),
        ),
        # 12: qualidade de leads por origem (utm_source) — volume + MQL rate
        (
            f"SELECT COALESCE(NULLIF(lower(trim(utm_source)),''),'orgânico/direto') AS source, "
            f"COUNT(*)::int AS vol, "
            f"COUNT(*) FILTER (WHERE score_lead IN {_MQL_SCORES})::int AS mqls "
            f"FROM leads WHERE data >= '{pstart}' AND data <= '{pend}' "
            f"GROUP BY 1 ORDER BY 2 DESC LIMIT 10",
            (),
        ),
        # 13: segmentos por produto (vendas do período) — qtd, montante, receita
        (
            f"SELECT COALESCE(NULLIF(trim(produto),''),'(sem produto)') AS produto, "
            f"COUNT(*)::int AS qtd, COALESCE(SUM(montante),0) AS montante, "
            f"COALESCE(SUM(receita),0) AS receita "
            f"FROM vendas WHERE data_fechamento >= '{pstart}' AND data_fechamento <= '{pend}' "
            f"GROUP BY 1 ORDER BY 3 DESC LIMIT 8",
            (),
        ),
        # 14: período anterior p/ delta de leads totais e vendas (qtd) — Δ MQL/conv
        (
            f"SELECT "
            f"(SELECT COUNT(*) FROM leads WHERE data >= '{prev_start}' AND data <= '{prev_end}')::int AS total_leads, "
            f"(SELECT COUNT(*) FROM leads WHERE data >= '{prev_start}' AND data <= '{prev_end}' "
            f"AND score_lead IN {_MQL_SCORES})::int AS mqls, "
            f"(SELECT COUNT(*) FROM vendas WHERE data_fechamento >= '{prev_start}' AND data_fechamento <= '{prev_end}')::int AS vendas",
            (),
        ),
    ]

    results = await gather_queries(queries)

    k = results[0][0] if results[0] else None
    spend = float(k["spend"]) if k else 0
    leads_pagos = int(k["leads"]) if k else 0
    impressoes = int(k["impressoes"]) if k else 0
    cliques = int(k["cliques"]) if k else 0

    prev_k = results[1][0] if results[1] else None
    prev_spend = float(prev_k["spend"]) if prev_k else 0
    prev_leads = int(prev_k["leads"]) if prev_k else 0

    f_row = results[2][0] if results[2] else None
    total_leads = int(f_row["total_leads"]) if f_row else 0
    mqls = int(f_row["mqls"]) if f_row else 0
    agendamentos = int(f_row["agendamentos"]) if f_row else 0
    vendas_qtd = int(f_row["vendas_qtd"]) if f_row else 0
    vendas_receita = float(f_row["vendas_receita"]) if f_row else 0
    vendas_montante = float(f_row["vendas_montante"]) if f_row else 0

    # ── §14 Métricas do modelo CFO ───────────────────────────────────────
    # Numerador investimento = spend (paid). Denominadores vêm do funil completo.
    cpl = spend / leads_pagos if leads_pagos > 0 else None  # paid leads
    cpl_total = spend / total_leads if total_leads > 0 else None  # all leads
    cpmql = spend / mqls if mqls > 0 else None
    cpag = spend / agendamentos if agendamentos > 0 else None
    cac = spend / vendas_qtd if vendas_qtd > 0 else None
    cpa = cac  # alias legado
    ctr = cliques / impressoes if impressoes > 0 else None
    ticket_medio = vendas_montante / vendas_qtd if vendas_qtd > 0 else None

    # ROAS canônico (decisão #2) = Montante / spend
    roas = vendas_montante / spend if spend > 0 else None
    roas_cash = vendas_receita / spend if spend > 0 else None

    # Cash + nova receita (§14.1: %CashC = Cash / Nova receita)
    cash_row = results[6][0] if results[6] else None
    cash_collected = float(cash_row["cash"]) if cash_row else 0
    nova_receita = float(cash_row["nova_receita"]) if cash_row else 0
    pct_cash_collected = cash_collected / nova_receita if nova_receita > 0 else None

    # Taxas de conversão
    tx_leads_mql = mqls / total_leads if total_leads > 0 else None
    tx_leads_ag = agendamentos / total_leads if total_leads > 0 else None
    tx_venda_ag = vendas_qtd / agendamentos if agendamentos > 0 else None

    # Ciclos médios em dias corridos (§14.1)
    ciclo_row = results[7][0] if results[7] else None
    ciclo_lead_venda = (
        float(ciclo_row["ciclo_lead_venda_dias"]) if ciclo_row and ciclo_row.get("ciclo_lead_venda_dias") is not None else None
    )
    ciclo_ag_venda = (
        float(ciclo_row["ciclo_ag_venda_dias"]) if ciclo_row and ciclo_row.get("ciclo_ag_venda_dias") is not None else None
    )

    # Canais utm_medium (§14.2: {cpc, email, paid, social})
    canais_aceitos = ("cpc", "email", "paid", "social")
    canais: dict[str, dict[str, int]] = {c: {"leads": 0, "mqls": 0} for c in canais_aceitos}
    canais["organico_direto"] = {"leads": 0, "mqls": 0}
    canais["outros"] = {"leads": 0, "mqls": 0}
    for r in results[8]:
        c = r["canal"]
        if c in canais:
            canais[c]["leads"] = int(r["leads"])
            canais[c]["mqls"] = int(r["mqls"])

    # ── Série mensal: pago × orgânico (12 meses) ─────────────────────────
    pago_por_mes = {r["mes"]: (int(r["leads_pagos"]), float(r["spend"])) for r in results[9]}
    total_por_mes = {r["mes"]: int(r["total"]) for r in results[10]}
    monthly_leads: list[dict[str, Any]] = []
    for i in range(12):
        mes = _months_back(period.end, 11 - i)[:7]  # 'YYYY-MM'
        pago, mspend = pago_por_mes.get(mes, (0, 0.0))
        total = total_por_mes.get(mes, 0)
        organico = max(total - pago, 0)
        monthly_leads.append(
            {"mes": mes, "pago": pago, "organico": organico, "total": total, "spend": mspend}
        )

    # ── Canais de mídia (tráfego pago mapeado por nome_campanha) ─────────
    canal_agg: dict[str, dict[str, float]] = {}
    for r in results[11]:
        canal = _canal_de(r["nome_campanha"])
        a = canal_agg.setdefault(
            canal, {"spend": 0.0, "leads": 0, "impressoes": 0, "cliques": 0}
        )
        a["spend"] += float(r["spend"])
        a["leads"] += int(r["leads"])
        a["impressoes"] += int(r["impressoes"])
        a["cliques"] += int(r["cliques"])
    channels = []
    for canal, a in canal_agg.items():
        lds = int(a["leads"])
        imp = int(a["impressoes"])
        clk = int(a["cliques"])
        channels.append(
            {
                "canal": canal,
                "spend": a["spend"],
                "leads": lds,
                "cpl": a["spend"] / lds if lds > 0 else None,
                "ctr": clk / imp if imp > 0 else None,
                "impressoes": imp,
                "cliques": clk,
                # ROAS/CAC por canal não são atribuíveis (vendas não trazem UTM).
                "roas": None,
            }
        )
    channels.sort(key=lambda c: c["spend"], reverse=True)

    # ── Qualidade de leads por origem (utm_source) ───────────────────────
    lq_total = sum(int(r["vol"]) for r in results[12]) or 1
    lead_quality = []
    for r in results[12]:
        vol = int(r["vol"])
        mq = int(r["mqls"])
        rate = mq / vol if vol > 0 else None
        lead_quality.append(
            {
                "source": r["source"],
                "vol": vol,
                "mqls": mq,
                "mql_rate": rate,
                "share": vol / lq_total,
                "quality": _quality_band(rate),
            }
        )

    # ── Segmentos por produto (vendas do período) ────────────────────────
    seg_total_mont = sum(float(r["montante"]) for r in results[13]) or 1
    segments = [
        {
            "produto": r["produto"],
            "qtd": int(r["qtd"]),
            "montante": float(r["montante"]),
            "receita": float(r["receita"]),
            "ticket": float(r["montante"]) / int(r["qtd"]) if int(r["qtd"]) > 0 else None,
            "share": float(r["montante"]) / seg_total_mont,
        }
        for r in results[13]
    ]

    # ── Deltas vs período anterior (p.p. de MQL e conversão) ─────────────
    pv = results[14][0] if results[14] else None
    prev_total_leads = int(pv["total_leads"]) if pv else 0
    prev_mqls = int(pv["mqls"]) if pv else 0
    prev_vendas = int(pv["vendas"]) if pv else 0
    prev_tx_leads_mql = prev_mqls / prev_total_leads if prev_total_leads > 0 else None
    prev_tx_venda_ag = None  # agendamentos do período anterior não consultados
    deltas = {
        "tx_leads_mql_pp": (tx_leads_mql - prev_tx_leads_mql)
        if (tx_leads_mql is not None and prev_tx_leads_mql is not None)
        else None,
        "vendas_pp": (vendas_qtd - prev_vendas) if pv else None,
    }

    return {
        "period": period.to_iso(),
        "previous_period": prev.to_iso(),
        # §14.3 ESCOPO — funil mede SÓ Aquisição. CS (Renov+Asc) não passa por aqui.
        "escopo": "aquisicao",
        "soma_ao_faturamento": False,
        "kpis": {
            "spend": spend,
            "spend_delta_pct": (spend - prev_spend) / prev_spend if prev_spend > 0 else None,
            "leads_pagos": leads_pagos,
            "leads_total": total_leads,
            "leads_delta_pct": (leads_pagos - prev_leads) / prev_leads if prev_leads > 0 else None,
            # §14.1 custos do funil
            "cpl": cpl,                       # spend / leads pagos
            "cpl_total": cpl_total,           # spend / total leads
            "cpmql": cpmql,
            "cpag": cpag,
            "cac": cac,                       # spend / vendas (= CPA)
            "cpa": cpa,                       # alias legado
            "ctr": ctr,
            # §14.1 receita
            "ticket_medio": ticket_medio,
            "pct_cash_collected": pct_cash_collected,
            "roas": roas,                       # canonical: Montante / spend
            "roas_cash": roas_cash,
            # §14.1 taxas
            "tx_leads_mql": tx_leads_mql,
            "tx_leads_ag": tx_leads_ag,
            "tx_venda_ag": tx_venda_ag,
            # §14.1 ciclos médios em dias
            "ciclo_medio_lead_venda_dias": ciclo_lead_venda,
            "ciclo_medio_ag_venda_dias": ciclo_ag_venda,
            # totais
            "vendas_atribuidas": vendas_qtd,
            "faturamento_periodo": vendas_montante,
            "receita_periodo": vendas_receita,
            "cash_collected": cash_collected,
        },
        # §14.2 canais utm_medium
        "canais": canais,
        "funil": {
            "total_leads": total_leads,
            "mqls": mqls,
            "agendamentos": agendamentos,
            "vendas": vendas_qtd,
        },
        "daily": [
            {"dia": r["dia"], "spend": float(r["spend"]), "leads": int(r["leads"])}
            for r in results[3]
        ],
        "top_campaigns": [
            {
                "nome": r["nome_campanha"],
                "canal": _canal_de(r["nome_campanha"]),
                "spend": float(r["spend"]),
                "leads": int(r["leads"]),
                "cpl": float(r["spend"]) / int(r["leads"]) if int(r["leads"]) > 0 else None,
            }
            for r in results[4]
        ],
        "sources": [
            {"source": r["source"], "qtd": int(r["qtd"])}
            for r in results[5]
        ],
        # ── blocos do redesign CFO (4 abas) ──────────────────────────────
        "monthly_leads": monthly_leads,
        "channels": channels,
        "lead_quality": lead_quality,
        "segments": segments,
        "deltas": deltas,
    }


@router.get("/marketing")
async def marketing(periodo: PeriodKey = Query("mtd")):
    key = make_key("marketing", periodo=periodo)
    return await cached(
        key,
        ttl_seconds=CACHE_TTL_METRICS,
        factory=lambda: _build_payload(periodo),
    )
