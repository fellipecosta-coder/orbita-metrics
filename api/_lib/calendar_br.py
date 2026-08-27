"""Calendário de dias úteis (BR) — port fiel de `lib/calendar/holidays.ts`.

Por que existe: o motor de metas por janela (visão global) precisa distribuir
meta por **dias úteis** server-side, e dias úteis dependem de feriados. Hoje a
lista canônica de feriados só vive em TypeScript (`lib/calendar/holidays.ts`);
no Python só há `weekday() < 5` espalhado, que ignora feriado e infla a meta de
semanas com feriado.

Princípio (ver memória feedback_estrutura_aditiva): **aditivo**. Este módulo NÃO
altera a `holidays.ts` — porta a mesma lógica. O `__main__` abaixo é o teste de
paridade: assere as datas exatas que a `holidays.ts` produz. Se a `holidays.ts`
mudar, re-sincronizar aqui (e o self-check deve continuar verde).

Fonte: Lei 9.093/1995 + Emenda Constitucional 90/2023 (Consciência Negra).

Sem dependências externas (só stdlib). Rodar o self-check:
    python api/_lib/calendar_br.py
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Iterable, Optional


# ---------------------------------------------------------------------------
# Recesso/ponto facultativo INTERNO da Órbita (além dos feriados nacionais).
# Vazio por default — preencher quando o PO confirmar (ex.: recesso de fim de
# ano). Datas aqui contam como NÃO-úteis no cálculo de meta. Aditivo: ninguém
# depende disso hoje.
# ---------------------------------------------------------------------------
EXTRA_NON_BUSINESS_DAYS: set[date] = set()


def easter(year: int) -> date:
    """Domingo de Páscoa — algoritmo de Meeus/Jones/Butcher.

    Port direto de `easter()` em lib/calendar/holidays.ts.
    """
    a = year % 19
    b = year // 100
    c = year % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    ll = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * ll) // 451
    month = (h + ll - 7 * m + 114) // 31
    day = ((h + ll - 7 * m + 114) % 31) + 1
    return date(year, month, day)


def _holidays_for_year(year: int) -> set[date]:
    """Feriados nacionais do ano — port de `holidaysForYear()` (holidays.ts)."""
    pasc = easter(year)
    return {
        date(year, 1, 1),                  # Confraternização Universal
        pasc - timedelta(days=48),         # Carnaval — segunda
        pasc - timedelta(days=47),         # Carnaval — terça
        pasc - timedelta(days=2),          # Sexta-feira Santa
        date(year, 4, 21),                 # Tiradentes
        date(year, 5, 1),                  # Dia do Trabalho
        pasc + timedelta(days=60),         # Corpus Christi
        date(year, 9, 7),                  # Independência
        date(year, 10, 12),                # Nossa Senhora Aparecida
        date(year, 11, 2),                 # Finados
        date(year, 11, 15),                # Proclamação da República
        date(year, 11, 20),                # Consciência Negra
        date(year, 12, 25),                # Natal
    }


_cache: dict[int, set[date]] = {}


def holidays_for_year(year: int) -> set[date]:
    """Feriados nacionais do ano (com cache). Equivale a getHolidaysForYear()."""
    if year not in _cache:
        _cache[year] = _holidays_for_year(year)
    return _cache[year]


def is_holiday(d: date) -> bool:
    """True se `d` é feriado nacional. Equivale a isHoliday()."""
    return d in holidays_for_year(d.year)


def is_business_day(d: date, extra: Optional[Iterable[date]] = None) -> bool:
    """True se `d` é dia útil: seg–sex, não feriado e não recesso interno.

    `extra` adiciona datas não-úteis pontuais (combinadas com
    EXTRA_NON_BUSINESS_DAYS).
    """
    if d.weekday() >= 5:               # 5=sáb, 6=dom
        return False
    if is_holiday(d):
        return False
    if d in EXTRA_NON_BUSINESS_DAYS:
        return False
    if extra is not None and d in set(extra):
        return False
    return True


def business_days(start: date, end: date, extra: Optional[Iterable[date]] = None) -> int:
    """Conta dias úteis no intervalo [start, end] (inclusivo). 0 se end < start."""
    if end < start:
        return 0
    extra_set = set(extra) if extra is not None else None
    count = 0
    d = start
    while d <= end:
        if is_business_day(d, extra_set):
            count += 1
        d += timedelta(days=1)
    return count


@dataclass
class BusinessDayProgress:
    total: int          # dias úteis na janela cheia [start, end]
    elapsed: int        # dias úteis de start até min(end, today) — INCLUI today se útil
    remaining: int      # total - elapsed (nunca negativo)


def business_day_progress(
    start: date,
    end: date,
    today: date,
    extra: Optional[Iterable[date]] = None,
) -> BusinessDayProgress:
    """Progresso de dias úteis de uma janela em relação a `today`.

    Convenção (espelha o calendar-context TS): `elapsed` inclui `today` se for
    dia útil. Se today < start, elapsed=0; se today > end, elapsed=total.
    """
    total = business_days(start, end, extra)
    if today < start:
        elapsed = 0
    elif today >= end:
        elapsed = total
    else:
        elapsed = business_days(start, today, extra)
    remaining = max(0, total - elapsed)
    return BusinessDayProgress(total=total, elapsed=elapsed, remaining=remaining)


def to_dict(p: BusinessDayProgress) -> dict:
    return {"total": p.total, "elapsed": p.elapsed, "remaining": p.remaining}


# ---------------------------------------------------------------------------
# Self-check / teste de paridade com holidays.ts (convenção meta_anual.py).
# Roda: python api/_lib/calendar_br.py
# ---------------------------------------------------------------------------
if __name__ == "__main__":  # pragma: no cover
    # 1) Páscoa — datas conhecidas (valida o algoritmo de Meeus).
    assert easter(2025) == date(2025, 4, 20), easter(2025)
    assert easter(2026) == date(2026, 4, 5), easter(2026)
    assert easter(2027) == date(2027, 3, 28), easter(2027)

    # 2) Paridade com holidays.ts — feriados móveis derivados de 2026
    #    (Páscoa 05/abr): Carnaval 16–17/fev, Sexta Santa 03/abr, Corpus 04/jun.
    h2026 = holidays_for_year(2026)
    for d in [
        date(2026, 1, 1), date(2026, 2, 16), date(2026, 2, 17), date(2026, 4, 3),
        date(2026, 4, 21), date(2026, 5, 1), date(2026, 6, 4), date(2026, 9, 7),
        date(2026, 10, 12), date(2026, 11, 2), date(2026, 11, 15), date(2026, 11, 20),
        date(2026, 12, 25),
    ]:
        assert d in h2026, f"feriado ausente: {d}"
    assert len(h2026) == 13, f"esperado 13 feriados, veio {len(h2026)}"

    # 3) Dia útil vs não-útil — casos verificáveis.
    assert is_business_day(date(2026, 1, 2)) is True       # sexta comum
    assert is_business_day(date(2026, 1, 3)) is False      # sábado
    assert is_business_day(date(2026, 1, 1)) is False      # feriado (quinta)
    assert business_days(date(2026, 1, 1), date(2026, 1, 1)) == 0   # só feriado
    assert business_days(date(2026, 1, 2), date(2026, 1, 2)) == 1   # só sexta

    # 4) INVARIANTE DE FECHAMENTO (= R11 do Gatekeeper): a soma dos dias úteis
    #    das semanas (seg–dom) que intersectam o mês == dias úteis do mês.
    #    É o que garante que metas semanais somam a meta mensal sem vazamento.
    mes_ini, mes_fim = date(2026, 6, 1), date(2026, 6, 30)
    util_mes = business_days(mes_ini, mes_fim)
    soma_semanas = 0
    cur = mes_ini - timedelta(days=mes_ini.weekday())  # segunda da 1ª semana
    while cur <= mes_fim:
        sem_ini = max(cur, mes_ini)
        sem_fim = min(cur + timedelta(days=6), mes_fim)
        soma_semanas += business_days(sem_ini, sem_fim)
        cur += timedelta(days=7)
    assert soma_semanas == util_mes, (soma_semanas, util_mes)

    # 5) elapsed + remaining == total (consistência do progresso).
    prog = business_day_progress(mes_ini, mes_fim, date(2026, 6, 8))
    assert prog.elapsed + prog.remaining == prog.total
    assert 0 < prog.elapsed < prog.total

    # 6) Recesso interno (extra) reduz dias úteis.
    sem_recesso = business_days(date(2026, 6, 1), date(2026, 6, 5))
    com_recesso = business_days(date(2026, 6, 1), date(2026, 6, 5), extra={date(2026, 6, 3)})
    assert com_recesso == sem_recesso - 1

    print("OK · api/_lib/calendar_br.py self-check + paridade holidays.ts passou")
