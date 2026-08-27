"""Motor de recortes temporais — §12 do spec_pipeline_preprocessamento.md v1.0.

Fornece:
  - 6 grãos canônicos: dia · semana · mês · trimestre · semestre · ano
  - Atalhos de janela: hoje · ontem · mtd · qtd · ytd · ultimos_N
  - Helpers de comparação: período anterior (mesmo tamanho) + YoY (1 ano atrás)
  - Geração de SQL `date_trunc()` apropriado pra cada grão

A série temporal preserva a granularidade: nada é colapsado. O caller
agrega via SQL (`GROUP BY <bucket>, <dims...>`) e o motor garante que o
bucket é consistente entre janela atual / anterior / YoY.

# Uso
    from api._lib.temporal import grain_sql_bucket, janela, comparar

    inicio, fim = janela("mtd")
    bucket_sql = grain_sql_bucket("mes", "data_ref")
    # → "date_trunc('month', data_ref)::date"

    janelas = comparar(inicio, fim)
    # → {atual: (i, f), anterior: (i, f), yoy: (i, f)}
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal, Optional


Grao = Literal["dia", "semana", "mes", "trimestre", "semestre", "ano"]

# Postgres `date_trunc` aceita: day, week, month, quarter, year.
# 'semestre' não existe nativo → emulamos via expressão custom.
_PG_TRUNC_MAP: dict[Grao, str] = {
    "dia": "day",
    "semana": "week",
    "mes": "month",
    "trimestre": "quarter",
    "ano": "year",
    # semestre → ver grain_sql_bucket()
    "semestre": "",
}


def grain_sql_bucket(grao: Grao, column: str = "data_ref") -> str:
    """Retorna expressão SQL pra agrupar o bucket do `grao` pedido.

    Exemplos:
      - dia:        date_trunc('day', col)::date
      - mes:        date_trunc('month', col)::date
      - semestre:   make_date(EXTRACT(YEAR FROM col)::int,
                              CASE WHEN EXTRACT(MONTH FROM col) <= 6 THEN 1 ELSE 7 END, 1)
    """
    if grao == "semestre":
        return (
            f"make_date("
            f"EXTRACT(YEAR FROM {column})::int, "
            f"CASE WHEN EXTRACT(MONTH FROM {column}) <= 6 THEN 1 ELSE 7 END, "
            f"1)"
        )
    trunc = _PG_TRUNC_MAP.get(grao)
    if not trunc:
        raise ValueError(f"grao invalido: {grao}")
    return f"date_trunc('{trunc}', {column})::date"


def grain_label_format(grao: Grao, bucket: date) -> str:
    """Formata um bucket pra label legível (front consome direto)."""
    if grao == "dia":
        return bucket.isoformat()                      # 2026-06-03
    if grao == "semana":
        iso = bucket.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"            # 2026-W23
    if grao == "mes":
        return f"{bucket.year}-{bucket.month:02d}"      # 2026-06
    if grao == "trimestre":
        q = (bucket.month - 1) // 3 + 1
        return f"{bucket.year}-Q{q}"                    # 2026-Q2
    if grao == "semestre":
        s = 1 if bucket.month <= 6 else 2
        return f"{bucket.year}-S{s}"                    # 2026-S1
    if grao == "ano":
        return str(bucket.year)                         # 2026
    raise ValueError(f"grao invalido: {grao}")


# ---------------------------------------------------------------------------
# Janelas / atalhos
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Janela:
    inicio: date
    fim: date

    def to_iso(self) -> dict:
        return {"inicio": self.inicio.isoformat(), "fim": self.fim.isoformat()}


def _today() -> date:
    return date.today()


def janela(atalho: str, hoje: Optional[date] = None) -> Janela:
    """Resolve um atalho de janela em (inicio, fim).

    Atalhos suportados:
      hoje · ontem · esta_semana · semana_passada · mtd · qtd · ytd
      ultimos_7 / ultimos_30 / ultimos_90
      mes_<YYYY-MM>  (ex: mes_2026-05)
      ano_<YYYY>     (ex: ano_2025)
    """
    h = hoje or _today()
    if atalho == "hoje":
        return Janela(h, h)
    if atalho == "ontem":
        d = h - timedelta(days=1)
        return Janela(d, d)
    if atalho == "esta_semana":
        # ISO: segunda = início. weekday(): seg=0..dom=6
        inicio = h - timedelta(days=h.weekday())
        return Janela(inicio, h)
    if atalho == "semana_passada":
        fim = h - timedelta(days=h.weekday() + 1)
        inicio = fim - timedelta(days=6)
        return Janela(inicio, fim)
    if atalho == "mtd":
        return Janela(h.replace(day=1), h)
    if atalho == "qtd":
        q_start_month = ((h.month - 1) // 3) * 3 + 1
        return Janela(date(h.year, q_start_month, 1), h)
    if atalho == "ytd":
        return Janela(date(h.year, 1, 1), h)
    if atalho.startswith("ultimos_"):
        try:
            n = int(atalho.split("_", 1)[1])
            return Janela(h - timedelta(days=n - 1), h)
        except (ValueError, IndexError) as e:
            raise ValueError(f"atalho ultimos_N invalido: {atalho}") from e
    if atalho.startswith("mes_"):
        try:
            y, m = atalho.split("_", 1)[1].split("-")
            yi, mi = int(y), int(m)
            inicio = date(yi, mi, 1)
            # último dia do mês
            if mi == 12:
                fim = date(yi, 12, 31)
            else:
                fim = date(yi, mi + 1, 1) - timedelta(days=1)
            return Janela(inicio, fim)
        except (ValueError, IndexError) as e:
            raise ValueError(f"atalho mes_ invalido: {atalho}") from e
    if atalho.startswith("ano_"):
        try:
            y = int(atalho.split("_", 1)[1])
            return Janela(date(y, 1, 1), date(y, 12, 31))
        except (ValueError, IndexError) as e:
            raise ValueError(f"atalho ano_ invalido: {atalho}") from e
    raise ValueError(f"atalho desconhecido: {atalho}")


def periodo_anterior(j: Janela) -> Janela:
    """Mesma duração imediatamente antes (spec §12.3)."""
    duracao = (j.fim - j.inicio).days + 1
    fim_ant = j.inicio - timedelta(days=1)
    return Janela(fim_ant - timedelta(days=duracao - 1), fim_ant)


def yoy(j: Janela) -> Janela:
    """Mesma janela 1 ano atrás (spec §12.3)."""
    try:
        inicio = j.inicio.replace(year=j.inicio.year - 1)
    except ValueError:
        inicio = j.inicio.replace(year=j.inicio.year - 1, day=28)
    try:
        fim = j.fim.replace(year=j.fim.year - 1)
    except ValueError:
        fim = j.fim.replace(year=j.fim.year - 1, day=28)
    return Janela(inicio, fim)


def comparar(j: Janela) -> dict[str, Janela]:
    """Spec §12.3 — atual + anterior (mesmo tamanho) + YoY."""
    return {
        "atual": j,
        "anterior": periodo_anterior(j),
        "yoy": yoy(j),
    }


# ---------------------------------------------------------------------------
# Smoke
# ---------------------------------------------------------------------------

if __name__ == "__main__":  # pragma: no cover
    # Grain bucket SQL
    assert "date_trunc('month'" in grain_sql_bucket("mes")
    assert "date_trunc('week'" in grain_sql_bucket("semana")
    assert "make_date" in grain_sql_bucket("semestre")
    assert grain_sql_bucket("ano") == "date_trunc('year', data_ref)::date"

    # Labels
    assert grain_label_format("dia", date(2026, 6, 3)) == "2026-06-03"
    assert grain_label_format("mes", date(2026, 6, 1)) == "2026-06"
    assert grain_label_format("trimestre", date(2026, 4, 1)) == "2026-Q2"
    assert grain_label_format("semestre", date(2026, 7, 1)) == "2026-S2"
    assert grain_label_format("semestre", date(2026, 6, 1)) == "2026-S1"
    assert grain_label_format("ano", date(2026, 6, 1)) == "2026"

    # Janelas
    hoje = date(2026, 6, 3)  # quarta
    j = janela("mtd", hoje=hoje)
    assert j.inicio == date(2026, 6, 1) and j.fim == hoje
    j = janela("ytd", hoje=hoje)
    assert j.inicio == date(2026, 1, 1) and j.fim == hoje
    j = janela("qtd", hoje=hoje)
    assert j.inicio == date(2026, 4, 1) and j.fim == hoje
    j = janela("esta_semana", hoje=hoje)
    assert j.inicio == date(2026, 6, 1)  # segunda
    j = janela("ultimos_7", hoje=hoje)
    assert (j.fim - j.inicio).days == 6
    j = janela("mes_2026-05")
    assert j.inicio == date(2026, 5, 1) and j.fim == date(2026, 5, 31)
    j = janela("ano_2025")
    assert j.inicio == date(2025, 1, 1) and j.fim == date(2025, 12, 31)

    # Comparações
    j = Janela(date(2026, 6, 1), date(2026, 6, 30))
    ant = periodo_anterior(j)
    assert ant.inicio == date(2026, 5, 2) and ant.fim == date(2026, 5, 31)
    yoy_j = yoy(j)
    assert yoy_j.inicio == date(2025, 6, 1) and yoy_j.fim == date(2025, 6, 30)

    print("OK · api/_lib/temporal.py self-check passou")
