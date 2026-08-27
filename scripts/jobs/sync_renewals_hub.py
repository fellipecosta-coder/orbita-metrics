"""Sincroniza Hub Trilha (Produto Supabase) → tabela cs_renovacoes_ascensoes.

Estratégia:
  1. Lê `renewals` do Supabase Produto via REST.
  2. Resolve nome_aluno via lookup em profiles.name (cache em memória).
  3. UPSERT em cs_renovacoes_ascensoes usando id = f"hub:{renewal.id}".
  4. Filtra status != 'cancelada' por padrão (canceladas não viram receita).

Padrão de mapeamento (renewals → cs_renovacoes_ascensoes):
  tipo='renovacao' | 'renovacao_atm'  →  tipo_venda='Renovação', e_renovacao=true
  tipo='ascensao'                     →  tipo_venda='Ascensão',  e_ascensao=true
  contrato_assinado=true              →  assinatura='Assinado', e_assinatura=true

Dependencies:
    pip install requests psycopg2-binary python-dotenv

ENV (.env.local ou GitHub secrets):
    PRODUTO_SUPABASE_URL, PRODUTO_SUPABASE_SERVICE_ROLE_KEY
    DATABASE_URL

CLI:
    python scripts/jobs/sync_renewals_hub.py             # últimos 60d
    python scripts/jobs/sync_renewals_hub.py --days 14
    python scripts/jobs/sync_renewals_hub.py --include-cancelled
    python scripts/jobs/sync_renewals_hub.py --dry-run
"""

from __future__ import annotations

import logging
import os
import sys
import time
from datetime import datetime, timedelta, timezone

try:
    import psycopg2
    from psycopg2.extras import execute_values
    import requests
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install requests psycopg2-binary python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))

MES_PT = {
    1: "Jan", 2: "Fev", 3: "Mar", 4: "Abr", 5: "Mai", 6: "Jun",
    7: "Jul", 8: "Ago", 9: "Set", 10: "Out", 11: "Nov", 12: "Dez",
}

TIPO_MAP = {
    "renovacao": ("Renovação", False, True),
    "renovacao_atm": ("Renovação", False, True),
    "ascensao": ("Ascensão", True, False),
}

# Produto vem do Hub em strings livres; normalizar pra match com CHECK.
PRODUTOS_VALIDOS = {"Aurora", "PDA Pro", "PDA Starter", "Mentoria Anual", "Mentoria Semestral", "Semestral antecipada"}


def normalize_produto(v: str | None) -> str | None:
    if not v:
        return None
    s = v.strip()
    if s in PRODUTOS_VALIDOS:
        return s
    low = s.lower()
    if "aurora" in low:
        return "Aurora"
    if "pda pro" in low or "pda-pro" in low:
        return "PDA Pro"
    if "pda starter" in low or "starter" in low:
        return "PDA Starter"
    if "mentoria anual" in low or "anual" in low:
        return "Mentoria Anual"
    if "semestral antecipada" in low or "antecipada" in low:
        return "Semestral antecipada"
    if "semestral" in low:
        return "Mentoria Semestral"
    return None


def _hub_get(path: str, params: dict | None = None) -> requests.Response:
    url = os.environ["PRODUTO_SUPABASE_URL"]
    key = os.environ["PRODUTO_SUPABASE_SERVICE_ROLE_KEY"]
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    r = requests.get(f"{url}{path}", headers=headers, params=params or {}, timeout=30)
    return r


def fetch_renewals(cutoff_date: str, include_cancelled: bool) -> list[dict]:
    """Pulla tudo de renewals com data_renovacao >= cutoff (paginação 1k/req)."""
    rows: list[dict] = []
    offset = 0
    while True:
        params = {
            "select": "*",
            "data_renovacao": f"gte.{cutoff_date}",
            "order": "data_renovacao.desc",
            "offset": str(offset),
            "limit": "1000",
        }
        if not include_cancelled:
            params["status"] = "neq.cancelada"
        r = _hub_get("/rest/v1/renewals", params)
        r.raise_for_status()
        batch = r.json()
        if not batch:
            break
        rows.extend(batch)
        if len(batch) < 1000:
            break
        offset += 1000
        time.sleep(0.2)
    return rows


_profile_cache: dict[str, str | None] = {}


def fetch_profile_name(mentee_id: str | None) -> str | None:
    if not mentee_id:
        return None
    if mentee_id in _profile_cache:
        return _profile_cache[mentee_id]
    r = _hub_get("/rest/v1/profiles", {
        "select": "name",
        "id": f"eq.{mentee_id}",
        "limit": "1",
    })
    if r.status_code != 200:
        _profile_cache[mentee_id] = None
        return None
    data = r.json()
    name = data[0].get("name") if data else None
    _profile_cache[mentee_id] = name
    return name


def renewal_to_row(r: dict) -> dict | None:
    rid = r.get("id")
    if not rid:
        return None
    tipo_raw = (r.get("tipo") or "").strip().lower()
    if tipo_raw not in TIPO_MAP:
        return None
    tipo_venda, e_ascensao, e_renovacao = TIPO_MAP[tipo_raw]

    data_fechamento = r.get("data_renovacao")
    if not data_fechamento:
        return None

    # Parse pra extrair mês/ano
    try:
        d = datetime.fromisoformat(data_fechamento).date()
    except (ValueError, TypeError):
        return None

    nome_aluno = fetch_profile_name(r.get("mentee_id"))
    if not nome_aluno:
        return None

    produto_norm = normalize_produto(r.get("produto"))
    if not produto_norm:
        log.warning("  skip renewal %s: produto %r não normalizável", r.get("id"), r.get("produto"))
        return None

    contrato = bool(r.get("contrato_assinado"))
    montante = r.get("montante")
    try:
        montante_num = float(montante) if montante is not None else None
    except (TypeError, ValueError):
        montante_num = None

    return {
        "id": f"hub:{rid}",
        "source_id": str(rid),
        "guardia": None,  # cs_id → cs_staff.name precisaria outra query; deixar p/ depois
        "vendedora": None,  # renewals não tem closer
        "nome_aluno": nome_aluno,
        "data_fechamento": d.isoformat(),
        "tipo_oportunidade": None,
        "tipo_venda": tipo_venda,
        "produto": produto_norm,
        "montante": montante_num,
        "assinatura": "Assinado" if contrato else "Pendente",
        "mes_referencia": MES_PT.get(d.month),
        "ano_referencia": d.year,
        "e_ascensao": e_ascensao,
        "e_renovacao": e_renovacao,
        "e_assinatura": contrato,
        "source": "hub-trilha",
    }


def upsert_rows(conn, rows: list[dict], dry: bool) -> int:
    if not rows:
        return 0
    if dry:
        return len(rows)
    values = [
        (
            r["id"], r["source_id"], r["guardia"], r["vendedora"], r["nome_aluno"],
            r["data_fechamento"], r["tipo_oportunidade"], r["tipo_venda"], r["produto"],
            r["montante"], r["assinatura"], r["mes_referencia"], r["ano_referencia"],
            r["e_ascensao"], r["e_renovacao"], r["e_assinatura"], r["source"],
        ) for r in rows
    ]
    with conn.cursor() as cur:
        execute_values(cur, """
            INSERT INTO cs_renovacoes_ascensoes
              (id, source_id, guardia, vendedora, nome_aluno, data_fechamento,
               tipo_oportunidade, tipo_venda, produto, montante, assinatura,
               mes_referencia, ano_referencia, e_ascensao, e_renovacao,
               e_assinatura, source)
            VALUES %s
            ON CONFLICT (id) DO UPDATE SET
              nome_aluno = EXCLUDED.nome_aluno,
              data_fechamento = EXCLUDED.data_fechamento,
              tipo_venda = EXCLUDED.tipo_venda,
              produto = EXCLUDED.produto,
              montante = EXCLUDED.montante,
              assinatura = EXCLUDED.assinatura,
              mes_referencia = EXCLUDED.mes_referencia,
              ano_referencia = EXCLUDED.ano_referencia,
              e_ascensao = EXCLUDED.e_ascensao,
              e_renovacao = EXCLUDED.e_renovacao,
              e_assinatura = EXCLUDED.e_assinatura,
              updated_at = NOW()
        """, values, page_size=100)
        conn.commit()
    return len(rows)


def main():
    days = 60
    dry = False
    include_cancelled = False
    if "--days" in sys.argv:
        days = int(sys.argv[sys.argv.index("--days") + 1])
    if "--dry-run" in sys.argv:
        dry = True
    if "--include-cancelled" in sys.argv:
        include_cancelled = True

    for env_name in ("PRODUTO_SUPABASE_URL", "PRODUTO_SUPABASE_SERVICE_ROLE_KEY", "DATABASE_URL"):
        if not os.environ.get(env_name):
            log.error("%s ausente", env_name)
            sys.exit(1)

    cutoff_date = (datetime.now(BRT) - timedelta(days=days)).date().isoformat()
    log.info("Fetching renewals desde %s (include_cancelled=%s)…", cutoff_date, include_cancelled)
    renewals = fetch_renewals(cutoff_date, include_cancelled)
    log.info("  → %d renewals retornadas", len(renewals))

    rows: list[dict] = []
    skipped_no_tipo = 0
    skipped_no_profile = 0
    for r in renewals:
        before = len(rows)
        row = renewal_to_row(r)
        if row:
            rows.append(row)
        else:
            tipo = (r.get("tipo") or "").strip().lower()
            if tipo not in TIPO_MAP:
                skipped_no_tipo += 1
            elif not fetch_profile_name(r.get("mentee_id")):
                skipped_no_profile += 1
    log.info("  → %d rows mapeadas (skip_tipo=%d, skip_profile=%d)",
             len(rows), skipped_no_tipo, skipped_no_profile)

    if not rows:
        log.info("Nada para upserted.")
        return

    conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=15)
    try:
        n = upsert_rows(conn, rows, dry)
        log.info("✓ upserted %d (dry=%s)", n, dry)

        # Sumário por tipo
        by_tipo: dict[str, tuple[int, float]] = {}
        for r in rows:
            t = r["tipo_venda"]
            n_, m_ = by_tipo.get(t, (0, 0.0))
            by_tipo[t] = (n_ + 1, m_ + (r["montante"] or 0))
        for t, (n_, m_) in sorted(by_tipo.items(), key=lambda x: -x[1][1]):
            log.info("  %-15s %d ops | R$ %s", t, n_, f"{m_:,.0f}")
    finally:
        conn.close()


if __name__ == "__main__":
    t0 = time.time()
    try:
        main()
        log.info("Job concluído em %.1fs", time.time() - t0)
    except Exception as e:
        log.error("Job falhou: %s", e)
        sys.exit(2)
