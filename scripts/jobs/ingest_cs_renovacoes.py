"""Ingere CSV de Renovações + Ascensões + Novas Vendas (CS) → cs_renovacoes_ascensoes.

Adaptação do script aja_metrics (Supabase REST) pra orbita-metrics (psycopg2 direto).

Fix mojibake (CSV UTF-8 lido como Latin-1 e re-encodado).
Dedup por (nome_aluno, data_fechamento, produto, montante).
Filtra linhas com data corrompida (dez./1899).
ON CONFLICT (id) DO UPDATE.

Dependencies: psycopg2-binary, python-dotenv

CLI:
    python scripts/jobs/ingest_cs_renovacoes.py path/to/file.csv
    python scripts/jobs/ingest_cs_renovacoes.py path/to/file.csv --source-tag maio-2026
"""

from __future__ import annotations

import csv
import logging
import os
import re
import sys
import unicodedata
from datetime import datetime, date

try:
    import psycopg2
    from psycopg2.extras import execute_values
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install psycopg2-binary python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)


def fix_mojibake(s: str) -> str:
    if not s:
        return s
    try:
        return s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s


def parse_money(v: str) -> float | None:
    if not v or not str(v).strip():
        return None
    v = str(v).strip().replace("R$", "").strip()
    if "," in v:
        v = v.replace(".", "").replace(",", ".")
    try:
        return float(v)
    except ValueError:
        return None


def parse_int_flag(v) -> bool:
    return str(v).strip() in {"1", "True", "true", "TRUE"}


def parse_date(v: str) -> str | None:
    if not v or not str(v).strip():
        return None
    s = str(v).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            d = datetime.strptime(s, fmt).date()
            if d.year < 2020 or d.year > 2100:
                return None
            return d.isoformat()
        except ValueError:
            continue
    return None


def normalize_produto(v: str) -> str | None:
    v = fix_mojibake((v or "").strip())
    valid = {
        "Aurora", "PDA Pro", "PDA Starter",
        "Mentoria Anual", "Mentoria Semestral", "Semestral antecipada",
    }
    return v if v in valid else None


def normalize_tipo_venda(v: str) -> str | None:
    v = fix_mojibake((v or "").strip())
    mapping = {
        "Renovação": "Renovação", "Nova venda": "Nova venda",
        "Ascensão": "Ascensão", "Migração PDA Pro": "Migração PDA Pro",
    }
    return mapping.get(v)


def main():
    if len(sys.argv) < 2:
        print("Uso: python ingest_cs_renovacoes.py <csv_path> [--source-tag TAG]", file=sys.stderr)
        sys.exit(1)
    csv_path = sys.argv[1]
    source_tag = "csv-import-" + date.today().isoformat()
    if "--source-tag" in sys.argv:
        source_tag = sys.argv[sys.argv.index("--source-tag") + 1]

    if not os.path.exists(csv_path):
        log.error("CSV não encontrado: %s", csv_path)
        sys.exit(1)

    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        log.error("DATABASE_URL ausente")
        sys.exit(1)

    seen_keys: set = set()
    rows: list[dict] = []
    invalid = 0
    duplicate = 0

    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for i, row in enumerate(reader, start=1):
            tipo_venda = normalize_tipo_venda(row.get("tipo_venda", ""))
            produto = normalize_produto(row.get("produto", ""))
            data_fechamento = parse_date(
                row.get("data_referencia_fechamento_date")
                or row.get("data_referencia_fechamento", "")
                or row.get("data_fechamento", "")
            )
            montante = parse_money(row.get("montante", "")) or parse_money(row.get("montante_numerico", ""))
            nome_aluno = fix_mojibake((row.get("nome_aluno") or "").strip())

            if not tipo_venda or not produto or not nome_aluno or data_fechamento is None:
                invalid += 1
                continue

            dkey = (nome_aluno, data_fechamento, produto, montante)
            if dkey in seen_keys:
                duplicate += 1
                continue
            seen_keys.add(dkey)

            rows.append({
                "id": f"{source_tag}:{i:06d}",
                "source_id": (row.get("id") or "").strip() or None,
                "guardia": fix_mojibake((row.get("guardia") or "").strip()) or None,
                "vendedora": fix_mojibake((row.get("vendedora") or "").strip()) or None,
                "nome_aluno": nome_aluno,
                "data_fechamento": data_fechamento,
                "tipo_oportunidade": fix_mojibake((row.get("tipo_oportunidade") or "").strip()) or None,
                "tipo_venda": tipo_venda,
                "produto": produto,
                "montante": montante,
                "assinatura": (row.get("assinatura") or "").strip() or "Assinado",
                "mes_referencia": (row.get("mes") or row.get("mes_referencia") or "").strip() or None,
                "ano_referencia": int(row["ano"]) if str(row.get("ano", "")).strip().isdigit() else None,
                "e_ascensao": parse_int_flag(row.get("e_ascensao", "0")),
                "e_renovacao": parse_int_flag(row.get("e_renovacao", "0")),
                "e_assinatura": parse_int_flag(row.get("e_assinatura", "1")),
                "source": source_tag,
            })

    log.info("Linhas válidas: %d | inválidas: %d | duplicatas: %d", len(rows), invalid, duplicate)
    if not rows:
        log.info("Nada para inserir.")
        return

    conn = psycopg2.connect(dsn, connect_timeout=15)
    try:
        with conn.cursor() as cur:
            values = [
                (
                    r["id"], r["source_id"], r["guardia"], r["vendedora"], r["nome_aluno"],
                    r["data_fechamento"], r["tipo_oportunidade"], r["tipo_venda"], r["produto"],
                    r["montante"], r["assinatura"], r["mes_referencia"], r["ano_referencia"],
                    r["e_ascensao"], r["e_renovacao"], r["e_assinatura"], r["source"],
                ) for r in rows
            ]
            execute_values(cur, """
                INSERT INTO cs_renovacoes_ascensoes
                  (id, source_id, guardia, vendedora, nome_aluno, data_fechamento,
                   tipo_oportunidade, tipo_venda, produto, montante, assinatura,
                   mes_referencia, ano_referencia, e_ascensao, e_renovacao,
                   e_assinatura, source)
                VALUES %s
                ON CONFLICT (id) DO UPDATE SET
                  vendedora = EXCLUDED.vendedora,
                  data_fechamento = EXCLUDED.data_fechamento,
                  tipo_venda = EXCLUDED.tipo_venda,
                  produto = EXCLUDED.produto,
                  montante = EXCLUDED.montante,
                  assinatura = EXCLUDED.assinatura,
                  updated_at = NOW()
            """, values, page_size=100)
        conn.commit()
        log.info("✓ %d linhas upserted", len(rows))

        # Sumário
        by_tipo: dict[str, tuple[int, float]] = {}
        for r in rows:
            t = r["tipo_venda"]
            n, m = by_tipo.get(t, (0, 0.0))
            by_tipo[t] = (n + 1, m + (r["montante"] or 0))
        for t, (n, m) in sorted(by_tipo.items(), key=lambda x: -x[1][1]):
            log.info("  %-20s %d ops | R$ %s", t, n, f"{m:,.0f}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
