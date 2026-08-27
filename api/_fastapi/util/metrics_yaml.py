"""Loader + executor dos YAMLs em contexto/metricas/*.

Cada YAML descreve UMA métrica com:
  metric: receita_total
  sql_template: SELECT SUM(valor) AS valor FROM hub WHERE ... {{date_filter}}
  date_field: data_referencia_fechamento_date
  source_tables: [hub]
  dimensions: [{name, column}, ...]

O endpoint /api/v2/metrics/{slug} carrega o YAML, substitui placeholders
e executa contra Postgres.
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

# api/_fastapi/util/metrics_yaml.py → 4 níveis acima é a raiz do projeto
PROJECT_ROOT = Path(__file__).resolve().parents[3]
METRICS_DIR = PROJECT_ROOT / "contexto" / "metricas"

# Guard contra SQL injection no template — só permitimos placeholders conhecidos
ALLOWED_PLACEHOLDERS = {"{{date_filter}}", "{{dimension_filters}}"}
PLACEHOLDER_RE = re.compile(r"\{\{[^}]+\}\}")


@lru_cache(maxsize=32)
def load_metric(slug: str) -> dict[str, Any]:
    """Carrega YAML por slug; cache LRU (cold start barato)."""
    if not slug or not slug.replace("_", "").isalnum():
        raise ValueError(f"slug inválido: {slug!r}")
    path = METRICS_DIR / f"{slug}.yaml"
    if not path.exists():
        raise FileNotFoundError(f"métrica não encontrada: {slug}")
    with path.open(encoding="utf-8") as f:
        data = yaml.safe_load(f)
    if not isinstance(data, dict) or "sql_template" not in data:
        raise ValueError(f"YAML inválido em {slug}: sem sql_template")
    return data


def list_metrics() -> list[dict[str, Any]]:
    """Lista todas as métricas disponíveis com display_name + description curta."""
    out: list[dict[str, Any]] = []
    for p in sorted(METRICS_DIR.glob("*.yaml")):
        if p.stem.startswith("_"):
            continue
        try:
            with p.open(encoding="utf-8") as f:
                data = yaml.safe_load(f) or {}
            out.append({
                "metric": data.get("metric") or p.stem,
                "display_name": data.get("display_name") or p.stem,
                "description": (data.get("description") or "").strip().split("\n")[0],
                "indicator_type": data.get("indicator_type") or "lagging",
                "source_tables": data.get("source_tables") or [],
            })
        except Exception:
            continue
    return out


def build_sql(
    spec: dict[str, Any],
    start_date: str,
    end_date: str,
    dimensions: list[str] | None = None,
) -> str:
    """Constrói SQL a partir do template substituindo placeholders.

    Não interpola valores user-controlled diretamente — só datas validadas
    como ISO antes de chegar aqui (a route faz isso). Dimensions são
    referências a colunas declaradas no YAML.
    """
    template: str = spec["sql_template"]
    date_field: str = spec.get("date_field") or "data_fechamento"

    # date_filter
    date_filter = f"AND {date_field} >= '{start_date}' AND {date_field} <= '{end_date}'"

    # dimension_filters não é placeholder de filtro, é placeholder de "extras".
    # Pra MVP, deixamos vazio (filtros adicionais vêm como GROUP BY na route).
    dimension_filters = ""

    sql = template
    sql = sql.replace("{{date_filter}}", date_filter)
    sql = sql.replace("{{dimension_filters}}", dimension_filters)

    # Sanity check — algum placeholder não substituído?
    remaining = PLACEHOLDER_RE.findall(sql)
    leftover = [p for p in remaining if p not in ALLOWED_PLACEHOLDERS]
    if leftover:
        raise ValueError(f"placeholders não suportados: {leftover}")

    # GROUP BY dinâmico — só se a métrica declara as dimensions no YAML
    if dimensions:
        allowed = {d["name"]: d["column"] for d in spec.get("dimensions") or []}
        groups: list[str] = []
        for dim in dimensions:
            if dim not in allowed:
                raise ValueError(f"dimension '{dim}' não declarada em {spec.get('metric')}")
            groups.append(allowed[dim])
        if groups:
            # Wrap original SQL (que tem SUM(...) só): a maior parte dos YAMLs faz
            # 'SELECT SUM(valor) AS valor FROM ... WHERE ...'. Pra split por dimensão
            # precisamos transformar pra 'SELECT col1, col2, SUM(valor)...'.
            # Solução pragmática pra MVP: insere os groups na cláusula SELECT antes
            # do agregado, e adiciona GROUP BY no fim.
            cols = ", ".join(groups)
            sql = re.sub(
                r"SELECT\s+",
                f"SELECT {cols}, ",
                sql,
                count=1,
                flags=re.IGNORECASE,
            )
            sql = sql.rstrip().rstrip(";") + f" GROUP BY {cols} ORDER BY {cols}"

    return sql
