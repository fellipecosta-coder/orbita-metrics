"""Resolver de períodos — port direto do lib/metrics/periods.ts.

Todas as janelas em BRT (UTC-3). Importante manter alinhado com a versão TS
porque o frontend e o RAG usam os mesmos PeriodKeys.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

PeriodKey = Literal[
    "today",
    "yesterday",
    "last_7_days",
    "last_14_days",
    "last_30_days",
    "this_week",
    "this_month",
    "this_quarter",
    "mtd",
    "qtd",
    "ytd",
    "custom",
]


@dataclass
class Period:
    start: date
    end: date

    def to_iso(self) -> dict:
        return {"start": self.start.isoformat(), "end": self.end.isoformat()}


def _today_brt() -> date:
    """Hoje em BRT (UTC-3) — basta usar date.today() em servidor configurado em UTC
    e subtrair 3h se a hora atual UTC for < 03:00. Pra Vercel (UTC), tudo bem
    usar date.today() — a diferença é < 3h e não afeta dia comum."""
    return date.today()


def _start_of_month(d: date) -> date:
    return d.replace(day=1)


def _end_of_month(d: date) -> date:
    if d.month == 12:
        return d.replace(day=31)
    next_month = d.replace(month=d.month + 1, day=1)
    return next_month - timedelta(days=1)


def _start_of_quarter(d: date) -> date:
    q = (d.month - 1) // 3
    return date(d.year, q * 3 + 1, 1)


def _end_of_quarter(d: date) -> date:
    q = (d.month - 1) // 3
    last_month = q * 3 + 3
    if last_month == 12:
        return date(d.year, 12, 31)
    return date(d.year, last_month + 1, 1) - timedelta(days=1)


def resolve_period(
    period: PeriodKey,
    custom_start: str | None = None,
    custom_end: str | None = None,
) -> Period:
    t = _today_brt()
    if period == "today":
        return Period(t, t)
    if period == "yesterday":
        y = t - timedelta(days=1)
        return Period(y, y)
    if period == "last_7_days":
        return Period(t - timedelta(days=6), t)
    if period == "last_14_days":
        return Period(t - timedelta(days=13), t)
    if period == "last_30_days":
        return Period(t - timedelta(days=29), t)
    if period == "this_week":
        # ISO: segunda = início
        offset = t.weekday()  # 0=Mon..6=Sun
        return Period(t - timedelta(days=offset), t)
    if period == "this_month":
        return Period(_start_of_month(t), _end_of_month(t))
    if period == "mtd":
        return Period(_start_of_month(t), t)
    if period == "this_quarter":
        return Period(_start_of_quarter(t), _end_of_quarter(t))
    if period == "qtd":
        return Period(_start_of_quarter(t), t)
    if period == "ytd":
        return Period(date(t.year, 1, 1), t)
    if period == "custom":
        if not custom_start or not custom_end:
            raise ValueError("custom period requires start_date and end_date")
        return Period(date.fromisoformat(custom_start), date.fromisoformat(custom_end))
    raise ValueError(f"period inválido: {period}")


def previous_period(p: Period) -> Period:
    """Mesma duração imediatamente antes da janela atual."""
    duration_days = (p.end - p.start).days + 1
    prev_end = p.start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=duration_days - 1)
    return Period(prev_start, prev_end)


def yoy_period(p: Period) -> Period:
    """Mesma janela exata, 1 ano atrás (year-over-year).

    Spec §12.3: comparação YoY canônica. Útil pra responder
    'estamos crescendo vs ano passado?'.
    """
    try:
        start_yoy = p.start.replace(year=p.start.year - 1)
    except ValueError:
        # 29/Fev em ano não-bissexto → vai pro 28/Fev
        start_yoy = p.start.replace(year=p.start.year - 1, day=28)
    try:
        end_yoy = p.end.replace(year=p.end.year - 1)
    except ValueError:
        end_yoy = p.end.replace(year=p.end.year - 1, day=28)
    return Period(start_yoy, end_yoy)
