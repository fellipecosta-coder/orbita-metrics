"""Aba Meta — progresso da meta anual de Faturamento Global.

Spec: docs/spec_pipeline_preprocessamento.md v1.0 §13.

Meta canônica 2026: **R$ 60.000.000** de faturamento bruto (Montante). Distribuição
default linear (R$ 5M/mês) — calibrável por mês (sazonalidade) via dict.

Retorna realizado YTD + pace vs alvo + projeção anual (run-rate) + ritmo
necessário pra fechar o ano.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Optional


META_ANUAL_DEFAULT = 60_000_000


@dataclass
class ProgressoMeta:
    meta_anual: float
    realizado_ytd: float
    pct_meta: float                       # 0..1
    gap: float                             # meta - realizado
    alvo_ate_hoje: Optional[float]         # alvo linear até a data
    pace: str                              # 'adiantado' | 'atrasado' | 'no_alvo'
    pace_delta: Optional[float]            # realizado - alvo_ate_hoje (sinal)
    projecao_anual: float                  # run-rate × dias_ano
    ritmo_necessario_mes: float            # gap / meses_restantes
    dias_decorridos: int
    dias_ano: int
    meses_restantes: int


def progresso_meta(
    realizado_ytd: float,
    *,
    meta_anual: float = META_ANUAL_DEFAULT,
    hoje: Optional[date] = None,
    distribuicao: dict[int, float] | str = "linear",
) -> ProgressoMeta:
    """Calcula o progresso da meta anual.

    Args:
        realizado_ytd: soma de Montante do ano corrente até `hoje`.
        meta_anual: R$ alvo. Default 60M (decisão #5 do levantamento).
        hoje: data de corte. Default = hoje.
        distribuicao: "linear" (default) OU dict {mes: valor} pra sazonalidade.

    Returns:
        ProgressoMeta com pct_meta, pace, projeção e ritmo necessário.
    """
    if hoje is None:
        hoje = date.today()
    ano = hoje.year
    inicio_ano = date(ano, 1, 1)
    fim_ano = date(ano, 12, 31)
    dias_decorridos = (hoje - inicio_ano).days + 1
    dias_ano = (fim_ano - inicio_ano).days + 1

    # Alvo acumulado até hoje
    alvo_ate_hoje: Optional[float] = None
    if distribuicao == "linear":
        alvo_ate_hoje = meta_anual * dias_decorridos / dias_ano
    elif isinstance(distribuicao, dict):
        # Soma dos meses fechados até hoje + parte proporcional do mês corrente
        total = 0.0
        for m in range(1, hoje.month):
            total += float(distribuicao.get(m, 0))
        # Mês corrente — fração linear dentro do mês
        if hoje.month in distribuicao:
            primeiro = date(ano, hoje.month, 1)
            if hoje.month == 12:
                ultimo = date(ano, 12, 31)
            else:
                ultimo = date(ano, hoje.month + 1, 1).replace(day=1)
                # último dia do mês = primeiro do próximo - 1
                from datetime import timedelta
                ultimo = ultimo - timedelta(days=1)
            dias_no_mes = (ultimo - primeiro).days + 1
            dias_passados_no_mes = (hoje - primeiro).days + 1
            total += float(distribuicao[hoje.month]) * (dias_passados_no_mes / dias_no_mes)
        alvo_ate_hoje = total

    gap = max(meta_anual - realizado_ytd, 0)
    pct = realizado_ytd / meta_anual if meta_anual > 0 else 0
    meses_restantes = max(1, 12 - hoje.month + 1)

    pace_delta: Optional[float] = None
    pace = "no_alvo"
    if alvo_ate_hoje is not None and alvo_ate_hoje > 0:
        pace_delta = realizado_ytd - alvo_ate_hoje
        if pace_delta >= 0:
            pace = "adiantado"
        elif pace_delta < 0:
            pace = "atrasado"

    projecao = (realizado_ytd / dias_decorridos * dias_ano) if dias_decorridos > 0 else 0.0
    ritmo = gap / meses_restantes if meses_restantes > 0 else 0.0

    return ProgressoMeta(
        meta_anual=float(meta_anual),
        realizado_ytd=float(realizado_ytd),
        pct_meta=float(pct),
        gap=float(gap),
        alvo_ate_hoje=float(alvo_ate_hoje) if alvo_ate_hoje is not None else None,
        pace=pace,
        pace_delta=float(pace_delta) if pace_delta is not None else None,
        projecao_anual=float(projecao),
        ritmo_necessario_mes=float(ritmo),
        dias_decorridos=int(dias_decorridos),
        dias_ano=int(dias_ano),
        meses_restantes=int(meses_restantes),
    )


def to_dict(p: ProgressoMeta) -> dict:
    """Converte pra dict (JSON-friendly) pro contrato do endpoint."""
    return {
        "meta_anual": p.meta_anual,
        "realizado_ytd": p.realizado_ytd,
        "pct_meta": p.pct_meta,
        "gap": p.gap,
        "alvo_ate_hoje": p.alvo_ate_hoje,
        "pace": p.pace,
        "pace_delta": p.pace_delta,
        "projecao_anual": p.projecao_anual,
        "ritmo_necessario_mes": p.ritmo_necessario_mes,
        "dias_decorridos": p.dias_decorridos,
        "dias_ano": p.dias_ano,
        "meses_restantes": p.meses_restantes,
    }


# Smoke test
if __name__ == "__main__":  # pragma: no cover
    # Cenário 1: meio do ano, no alvo
    p = progresso_meta(30_000_000, hoje=date(2026, 7, 1))
    assert 0.4 < p.pct_meta < 0.55
    assert p.gap == 30_000_000
    assert p.pace in ("adiantado", "atrasado", "no_alvo")
    # Cenário 2: bem adiantado
    p = progresso_meta(50_000_000, hoje=date(2026, 6, 30))
    assert p.pace == "adiantado"
    assert p.projecao_anual > 60_000_000
    # Cenário 3: atrasado
    p = progresso_meta(10_000_000, hoje=date(2026, 8, 15))
    assert p.pace == "atrasado"
    print("OK · api/_lib/meta_anual.py self-check passou")
