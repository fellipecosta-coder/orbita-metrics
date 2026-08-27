"""Motor de metas por janela — distribui meta por **dias úteis** (visão global).

Foco MVP (ver docs/visao-global-metas-conversa.md): a visão global do Hub mostra
4 janelas (semana/mês/trimestre/ano), cada uma com meta-vs-realizado + pace. A
meta canônica é **Faturamento Global** (`metas.receita_total`), NÃO a meta de squad.

Decisões que este módulo implementa:
- Mês/trimestre/ano vêm da tabela `metas` (fallback mensal → trimestral/3 → anual/12),
  espelhando `aquisicao._resolve_meta`.
- **Semana é derivada** do(s) mês(es) que ela toca, por dias úteis:
  `meta_semana = Σ_mês  meta_mês × dias_úteis(semana ∩ mês) / dias_úteis(mês)`.
  Fecha por construção (Σ semanas = mês) — é o invariante R11 do Gatekeeper.
- ML/sazonalidade (Prophet) é camada 2: trocaria o peso "dias úteis" por
  "dias úteis × sazonalidade", mantendo o contrato. Fora do MVP.

Princípio aditivo (memória feedback_estrutura_aditiva): NÃO altera `meta_anual.py`
nem `receita.py` (que ficam como fallback). A leitura da tabela é **injetável**
via `MetaSource` — fixtures nos testes, DB-backed na Fase 2 (endpoint).

Sem dependências externas além de `calendar_br`. Self-check:
    python api/_lib/metas/engine.py
"""
from __future__ import annotations

import pathlib
import sys
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Optional, Protocol

# calendar_br vive em api/_lib/ (pasta-pai). Garante import tanto como pacote
# (runtime FastAPI, com api/ no path) quanto rodando este arquivo direto.
_LIB = pathlib.Path(__file__).resolve().parents[1]
if str(_LIB) not in sys.path:
    sys.path.insert(0, str(_LIB))
import calendar_br as cal  # noqa: E402


JanelaKey = str  # 'semana' | 'mes' | 'trimestre' | 'ano'
BANDA_MORTA = 0.02  # ±2% em torno do alvo conta como 'no_alvo' (evita piscar)


# ---------------------------------------------------------------------------
# Fonte de metas (injetável) — lê a tabela `metas` (metric='receita_total').
# ---------------------------------------------------------------------------
class MetaSource(Protocol):
    def mensal(self, ano: int, mes: int) -> Optional[float]: ...
    def trimestral(self, ano: int, tri: int) -> Optional[float]: ...
    def anual(self, ano: int) -> Optional[float]: ...


@dataclass
class DictMetaSource:
    """MetaSource em memória — pra testes/fixtures.

    Chaves: mensais {(ano,mes): valor}, trimestrais {(ano,tri): valor},
    anuais {ano: valor}.
    """
    mensais: dict[tuple[int, int], float] = None      # type: ignore[assignment]
    trimestrais: dict[tuple[int, int], float] = None  # type: ignore[assignment]
    anuais: dict[int, float] = None                   # type: ignore[assignment]

    def __post_init__(self):
        self.mensais = self.mensais or {}
        self.trimestrais = self.trimestrais or {}
        self.anuais = self.anuais or {}

    def mensal(self, ano: int, mes: int) -> Optional[float]:
        return self.mensais.get((ano, mes))

    def trimestral(self, ano: int, tri: int) -> Optional[float]:
        return self.trimestrais.get((ano, tri))

    def anual(self, ano: int) -> Optional[float]:
        return self.anuais.get(ano)


def resolve_meta_mensal(src: MetaSource, ano: int, mes: int) -> Optional[float]:
    """Meta do mês: mensal → trimestral/3 → anual/12. (espelha _resolve_meta)"""
    v = src.mensal(ano, mes)
    if v is not None:
        return v
    tri = (mes - 1) // 3 + 1
    vt = src.trimestral(ano, tri)
    if vt is not None:
        return vt / 3
    va = src.anual(ano)
    if va is not None:
        return va / 12
    return None


def resolve_meta_trimestral(src: MetaSource, ano: int, tri: int) -> Optional[float]:
    """Meta do trimestre: trimestral → anual/4 → soma dos 3 meses."""
    v = src.trimestral(ano, tri)
    if v is not None:
        return v
    va = src.anual(ano)
    if va is not None:
        return va / 4
    meses = [tri * 3 - 2, tri * 3 - 1, tri * 3]
    vals = [src.mensal(ano, m) for m in meses]
    if all(x is not None for x in vals):
        return float(sum(vals))  # type: ignore[arg-type]
    return None


def resolve_meta_anual(src: MetaSource, ano: int) -> Optional[float]:
    """Meta do ano: anual → soma de 4 trimestres → soma de 12 meses → None.

    NÃO infere o ano a partir de um único trimestre (evita extrapolação errada).
    """
    v = src.anual(ano)
    if v is not None:
        return v
    tris = [src.trimestral(ano, t) for t in (1, 2, 3, 4)]
    if all(x is not None for x in tris):
        return float(sum(tris))  # type: ignore[arg-type]
    meses = [src.mensal(ano, m) for m in range(1, 13)]
    if all(x is not None for x in meses):
        return float(sum(meses))  # type: ignore[arg-type]
    return None


# ---------------------------------------------------------------------------
# Fronteiras das janelas (semântica de periods.py, inline p/ rodar standalone).
# ---------------------------------------------------------------------------
def _end_of_month(d: date) -> date:
    if d.month == 12:
        return d.replace(day=31)
    return d.replace(month=d.month + 1, day=1) - timedelta(days=1)


def janela_bounds(janela: JanelaKey, hoje: date) -> tuple[date, date]:
    """Retorna [inicio, fim] da janela CHEIA (denominador da meta)."""
    if janela == "semana":
        seg = hoje - timedelta(days=hoje.weekday())  # ISO segunda
        return seg, seg + timedelta(days=6)
    if janela == "mes":
        return hoje.replace(day=1), _end_of_month(hoje)
    if janela == "trimestre":
        q = (hoje.month - 1) // 3
        ini = date(hoje.year, q * 3 + 1, 1)
        fim_mes = q * 3 + 3
        fim = date(hoje.year, 12, 31) if fim_mes == 12 else date(hoje.year, fim_mes + 1, 1) - timedelta(days=1)
        return ini, fim
    if janela == "ano":
        return date(hoje.year, 1, 1), date(hoje.year, 12, 31)
    raise ValueError(f"janela inválida: {janela}")


def _months_in_range(start: date, end: date) -> list[tuple[int, int]]:
    """Lista (ano, mes) que o intervalo toca."""
    out: list[tuple[int, int]] = []
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        out.append((y, m))
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def meta_da_janela(
    src: MetaSource,
    janela: JanelaKey,
    hoje: date,
    extra: Optional[set[date]] = None,
) -> Optional[float]:
    """Meta da janela cheia. Semana é derivada por dias úteis dos meses que toca."""
    if janela == "mes":
        return resolve_meta_mensal(src, hoje.year, hoje.month)
    if janela == "trimestre":
        return resolve_meta_trimestral(src, hoje.year, (hoje.month - 1) // 3 + 1)
    if janela == "ano":
        return resolve_meta_anual(src, hoje.year)
    if janela == "semana":
        seg, dom = janela_bounds("semana", hoje)
        total = 0.0
        for (ano, mes) in _months_in_range(seg, dom):
            meta_mes = resolve_meta_mensal(src, ano, mes)
            if meta_mes is None:
                return None  # não dá pra derivar sem a meta do mês
            mes_ini = date(ano, mes, 1)
            mes_fim = _end_of_month(mes_ini)
            inter_ini = max(seg, mes_ini)
            inter_fim = min(dom, mes_fim)
            ud_mes = cal.business_days(mes_ini, mes_fim, extra)
            if ud_mes == 0:
                continue
            ud_inter = cal.business_days(inter_ini, inter_fim, extra)
            total += meta_mes * ud_inter / ud_mes
        return total
    raise ValueError(f"janela inválida: {janela}")


# ---------------------------------------------------------------------------
# Progresso da janela: realizado vs meta + pace + projeção + ritmo.
# `realizado` é fornecido por quem chama (endpoint lê da fonte consolidada).
# ---------------------------------------------------------------------------
@dataclass
class ProgressoJanela:
    janela: JanelaKey
    inicio: str
    fim: str
    realizado: float
    meta: Optional[float]
    pct_meta: Optional[float]                  # realizado/meta (0..1+)
    alvo_ate_agora: Optional[float]
    pace: str                                  # adiantado|no_alvo|atrasado|inicio|sem_meta
    pace_delta: Optional[float]                # realizado - alvo
    projecao: Optional[float]                  # fechamento no ritmo atual
    ritmo_necessario_dia_util: Optional[float]
    dias_uteis: dict                           # {total, elapsed, remaining}


def progresso_janela(
    src: MetaSource,
    janela: JanelaKey,
    realizado: float,
    hoje: date,
    extra: Optional[set[date]] = None,
) -> ProgressoJanela:
    ini, fim = janela_bounds(janela, hoje)
    prog = cal.business_day_progress(ini, fim, hoje, extra)
    meta = meta_da_janela(src, janela, hoje, extra)

    # Projeção (run-rate por dia útil) — independe da meta.
    projecao: Optional[float] = None
    if prog.elapsed > 0:
        projecao = realizado / prog.elapsed * prog.total

    base = dict(
        janela=janela, inicio=ini.isoformat(), fim=fim.isoformat(),
        realizado=float(realizado), dias_uteis=cal.to_dict(prog),
    )

    if meta is None:
        return ProgressoJanela(
            meta=None, pct_meta=None, alvo_ate_agora=None, pace="sem_meta",
            pace_delta=None, projecao=projecao, ritmo_necessario_dia_util=None, **base,
        )

    pct = realizado / meta if meta > 0 else None
    ritmo = (max(meta - realizado, 0) / prog.remaining) if prog.remaining > 0 else 0.0

    if prog.elapsed == 0:  # início da janela — sem alvo/pace ainda
        return ProgressoJanela(
            meta=float(meta), pct_meta=pct, alvo_ate_agora=0.0, pace="inicio",
            pace_delta=None, projecao=projecao, ritmo_necessario_dia_util=ritmo, **base,
        )

    alvo = meta * prog.elapsed / prog.total if prog.total > 0 else 0.0
    pace_delta = realizado - alvo
    if alvo > 0 and abs(pace_delta) <= alvo * BANDA_MORTA:
        pace = "no_alvo"
    elif pace_delta >= 0:
        pace = "adiantado"
    else:
        pace = "atrasado"

    return ProgressoJanela(
        meta=float(meta), pct_meta=pct, alvo_ate_agora=alvo, pace=pace,
        pace_delta=pace_delta, projecao=projecao, ritmo_necessario_dia_util=ritmo, **base,
    )


def to_dict(p: ProgressoJanela) -> dict:
    return {
        "janela": p.janela, "inicio": p.inicio, "fim": p.fim,
        "realizado": p.realizado, "meta": p.meta, "pct_meta": p.pct_meta,
        "alvo_ate_agora": p.alvo_ate_agora, "pace": p.pace, "pace_delta": p.pace_delta,
        "projecao": p.projecao, "ritmo_necessario_dia_util": p.ritmo_necessario_dia_util,
        "dias_uteis": p.dias_uteis,
    }


# ---------------------------------------------------------------------------
# Self-check (convenção meta_anual.py / calendar_br.py).
#   python api/_lib/metas/engine.py
# ---------------------------------------------------------------------------
if __name__ == "__main__":  # pragma: no cover
    # Fixture: só trimestral Q2 2026 = 18M (igual ao seed real da migration 007).
    src = DictMetaSource(trimestrais={(2026, 2): 18_000_000})

    # 1) Fallback: meta mensal = trimestral/3 = 6M; meta do trimestre = 18M.
    assert resolve_meta_mensal(src, 2026, 6) == 6_000_000
    assert meta_da_janela(src, "mes", date(2026, 6, 8)) == 6_000_000
    assert meta_da_janela(src, "trimestre", date(2026, 6, 8)) == 18_000_000
    # Ano não inferível de 1 trimestre → None (não extrapola).
    assert meta_da_janela(src, "ano", date(2026, 6, 8)) is None

    # 2) INVARIANTE DE FECHAMENTO (= R11 do Gatekeeper): a soma das porções de
    #    junho de todas as semanas que tocam junho == meta de junho (6M).
    meta_mes = resolve_meta_mensal(src, 2026, 6)
    mes_ini, mes_fim = date(2026, 6, 1), date(2026, 6, 30)
    ud_mes = cal.business_days(mes_ini, mes_fim)
    soma_porcoes = 0.0
    cur = mes_ini - timedelta(days=mes_ini.weekday())
    while cur <= mes_fim:
        s_ini, s_fim = max(cur, mes_ini), min(cur + timedelta(days=6), mes_fim)
        soma_porcoes += meta_mes * cal.business_days(s_ini, s_fim) / ud_mes
        cur += timedelta(days=7)
    assert abs(soma_porcoes - meta_mes) < 0.01, (soma_porcoes, meta_mes)

    # 3) Semana cross-mês (29/jun–05/jul) usa metas de jun E jul.
    src2 = DictMetaSource(mensais={(2026, 6): 6_000_000, (2026, 7): 9_000_000})
    seg, dom = janela_bounds("semana", date(2026, 7, 1))  # semana de 29/jun
    assert seg == date(2026, 6, 29) and dom == date(2026, 7, 5)
    m_jun = 6_000_000 * cal.business_days(date(2026, 6, 29), date(2026, 6, 30)) / cal.business_days(date(2026, 6, 1), date(2026, 6, 30))
    m_jul = 9_000_000 * cal.business_days(date(2026, 7, 1), date(2026, 7, 5)) / cal.business_days(date(2026, 7, 1), date(2026, 7, 31))
    assert abs(meta_da_janela(src2, "semana", date(2026, 7, 1)) - (m_jun + m_jul)) < 0.01

    # 4) Progresso: atrasado quando realizado < alvo.
    p = progresso_janela(src, "mes", realizado=1_000_000, hoje=date(2026, 6, 22))
    assert p.meta == 6_000_000 and p.pct_meta is not None
    assert p.dias_uteis["elapsed"] + p.dias_uteis["remaining"] == p.dias_uteis["total"]
    assert p.alvo_ate_agora > p.realizado and p.pace == "atrasado"
    assert p.ritmo_necessario_dia_util > 0 and p.projecao is not None

    # 5) Sem meta → pace 'sem_meta', mas projeção ainda calculada.
    psem = progresso_janela(DictMetaSource(), "ano", realizado=5_000_000, hoje=date(2026, 6, 22))
    assert psem.meta is None and psem.pace == "sem_meta" and psem.projecao is not None

    # 6) Recesso interno reduz dias úteis e, logo, o alvo.
    p_extra = progresso_janela(src, "mes", 1_000_000, date(2026, 6, 22), extra={date(2026, 6, 23), date(2026, 6, 24)})
    assert p_extra.dias_uteis["total"] < p.dias_uteis["total"]

    print("OK · api/_lib/metas/engine.py self-check passou")
