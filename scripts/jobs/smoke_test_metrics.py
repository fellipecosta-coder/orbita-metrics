"""Smoke-test pra todos os YAMLs de métricas em contexto/metricas/*.yaml.

Roda cada sql_template (sem placeholders) contra o banco real e falha o
processo se algum YAML quebrar. Pega bugs tipo:
  - relation/column inexistente
  - typo em column name
  - SQL malformado

Dependencies: psycopg2-binary, pyyaml, python-dotenv

CLI:
    python scripts/jobs/smoke_test_metrics.py                # roda todos
    python scripts/jobs/smoke_test_metrics.py --strict       # falha se algum NULL
"""

from __future__ import annotations

import glob
import os
import sys

try:
    import psycopg2
    import yaml
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install psycopg2-binary pyyaml python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)


def main():
    strict = "--strict" in sys.argv
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        print("DATABASE_URL ausente", file=sys.stderr)
        sys.exit(2)

    conn = psycopg2.connect(dsn, connect_timeout=15)
    failures: list[tuple[str, str]] = []
    nulls: list[str] = []
    ok = 0

    paths = sorted(glob.glob("contexto/metricas/*.yaml"))
    for path in paths:
        name = os.path.basename(path).replace(".yaml", "")
        with open(path) as f:
            meta = yaml.safe_load(f)
        sql = (meta.get("sql_template") or "").replace("{{date_filter}}", "").replace("{{dimension_filters}}", "")
        if not sql.strip():
            failures.append((name, "sql_template vazio"))
            continue
        try:
            with conn.cursor() as cur:
                cur.execute(sql)
                row = cur.fetchone()
                if row is None or all(v is None for v in row):
                    nulls.append(name)
                ok += 1
                print(f"  ✓ {name}")
        except Exception as e:
            msg = str(e).split("\n")[0][:120]
            failures.append((name, msg))
            print(f"  ✗ {name} — {msg}")
        conn.rollback()

    conn.close()

    print(f"\n{ok}/{len(paths)} métricas executaram sem erro.")
    if nulls:
        print(f"\n⚠️  {len(nulls)} métrica(s) retornaram só NULL (dados ausentes ou filtro errado):")
        for n in nulls:
            print(f"    - {n}")

    if failures:
        print(f"\n❌ {len(failures)} métrica(s) falharam:", file=sys.stderr)
        for name, msg in failures:
            print(f"    {name}: {msg}", file=sys.stderr)
        sys.exit(1)

    if strict and nulls:
        print(f"\n❌ --strict: falha porque {len(nulls)} métrica(s) só retornaram NULL", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
