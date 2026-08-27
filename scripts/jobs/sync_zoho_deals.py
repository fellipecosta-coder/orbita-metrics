"""Sincroniza deals do Zoho CRM → tabela deals (Supabase).

⚠️ FONTE SECUNDÁRIA (despriorizada — ver docs/FONTES.md): pipeline Zoho NÃO é canônico.

Roda a cada 30 minutos via GitHub Actions cron.
Usa o mesmo OAuth2 já configurado em sync_comparecimentos.py.

Dependências: requests, psycopg2-binary, python-dotenv

CLI:
    python scripts/jobs/sync_zoho_deals.py          # sincroniza todos os deals abertos
    python scripts/jobs/sync_zoho_deals.py --days 7  # só alterados nos últimos 7 dias
    python scripts/jobs/sync_zoho_deals.py --dry-run # imprime sem salvar

Env vars (mesmo .env.local que sync_comparecimentos.py):
    ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN
    DATABASE_URL (ou SUPABASE_DB_URL)
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
import time
from datetime import date, datetime, timedelta, timezone

try:
    import requests
    import psycopg2
    from psycopg2.extras import execute_values
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install requests psycopg2-binary python-dotenv  ({e})", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))

# ── Mapeamento stage Zoho → stage canônico ──────────────────────────────────
STAGE_CANONICAL: dict[str, str] = {
    # Abertas
    "Qualificação":           "Qualificação",
    "Reunião Agendada":       "Reunião Agendada",
    "Em Negociação":          "Em Negociação",
    "Proposta Enviada":       "Proposta Enviada",
    "Sinal/Entrada":          "Proposta Enviada",
    "Aguardando Assinatura":  "Proposta Enviada",
    # Fechadas
    "Ganho":                  "Ganho",
    "Assinatura":             "Ganho",
    "Perdido":                "Perdido",
    "Descartado":             "Perdido",
    "Não Compareceu":         "Perdido",
}

# Probabilidade padrão por stage
STAGE_PROBABILITY: dict[str, int] = {
    "Qualificação":     20,
    "Reunião Agendada": 40,
    "Em Negociação":    60,
    "Proposta Enviada": 75,
    "Ganho":           100,
    "Perdido":           0,
}

# ── Auth Zoho ────────────────────────────────────────────────────────────────
_token_cache: dict = {}

def get_access_token() -> str:
    """Busca access_token via refresh_token. Cacheia por 50 min."""
    global _token_cache
    if _token_cache.get("expires_at", 0) > time.time() + 60:
        return _token_cache["access_token"]

    r = requests.post("https://accounts.zoho.com/oauth/v2/token", data={
        "grant_type": "refresh_token",
        "client_id": os.environ["ZOHO_CLIENT_ID"],
        "client_secret": os.environ["ZOHO_CLIENT_SECRET"],
        "refresh_token": os.environ["ZOHO_REFRESH_TOKEN"],
    }, timeout=15)
    r.raise_for_status()
    data = r.json()
    _token_cache = {
        "access_token": data["access_token"],
        "expires_at": time.time() + int(data.get("expires_in", 3600)),
    }
    log.info("Token Zoho obtido (expira em %d min)", int(data.get("expires_in", 3600)) // 60)
    return _token_cache["access_token"]


def fetch_deals(modified_since: str | None = None) -> list[dict]:
    """Busca deals do Zoho via API v2.
    modified_since: ISO datetime string para filtrar apenas alterações recentes.
    """
    token = get_access_token()
    headers = {
        "Authorization": f"Zoho-oauthtoken {token}",
        "Content-Type": "application/json",
    }
    fields = [
        "id", "Deal_Name", "Stage", "Amount", "Probability",
        "Owner", "Lead_Source", "Contact_Name",
        "Email", "Mobile", "Closing_Date",
        "Created_Time", "Modified_Time", "Last_Activity_Time",
        "Product_Name", "Description",
    ]
    # Custom fields SDR (podem variar por org)
    extra_fields = ["SDR_Name", "SDR", "Assigned_SDR"]

    params: dict = {
        "fields": ",".join(fields + extra_fields),
        "per_page": 200,
        "sort_by": "Modified_Time",
        "sort_order": "desc",
    }
    if modified_since:
        params["if_modified_since"] = modified_since

    all_deals: list[dict] = []
    page = 1
    while True:
        params["page"] = page
        r = requests.get(
            "https://www.zohoapis.com/crm/v2/Deals",
            headers=headers, params=params, timeout=30,
        )
        if r.status_code == 204:
            break  # Sem mais dados
        r.raise_for_status()
        data = r.json()
        batch = data.get("data", [])
        all_deals.extend(batch)
        info = data.get("info", {})
        if not info.get("more_records", False):
            break
        page += 1
        time.sleep(0.2)  # rate limit

    log.info("Zoho: %d deals carregados", len(all_deals))
    return all_deals


def parse_deal(raw: dict) -> dict:
    """Mapeia um deal Zoho para o schema da tabela deals."""
    stage_raw = raw.get("Stage") or "Qualificação"
    stage = STAGE_CANONICAL.get(stage_raw, stage_raw)
    prob = raw.get("Probability") or STAGE_PROBABILITY.get(stage, 20)

    # SDR — tenta vários campos customizados
    sdr = (raw.get("SDR_Name") or raw.get("SDR") or raw.get("Assigned_SDR") or "")
    if isinstance(sdr, dict):
        sdr = sdr.get("name", "")

    # Closer = owner
    owner = raw.get("Owner") or {}
    closer = owner.get("name", "") if isinstance(owner, dict) else str(owner)

    def _date(v: str | None) -> str | None:
        if not v:
            return None
        return v[:10]  # YYYY-MM-DD

    def _dt(v: str | None) -> str | None:
        if not v:
            return None
        return v  # ISO 8601

    today = datetime.now(BRT).date()
    data_entrada_str = _date(raw.get("Created_Time"))
    dias_em_aberto: int | None = None
    if data_entrada_str:
        try:
            dias_em_aberto = (today - date.fromisoformat(data_entrada_str)).days
        except Exception:
            pass

    return {
        "zoho_id":                    str(raw.get("id", "")),
        "nome_lead":                  raw.get("Deal_Name") or raw.get("Contact_Name") or "—",
        "email_lead":                 raw.get("Email"),
        "telefone_lead":              raw.get("Mobile"),
        "closer":                     closer or None,
        "sdr":                        sdr or None,
        "stage":                      stage,
        "probabilidade":              int(prob) if prob is not None else 20,
        "valor_potencial":            float(raw.get("Amount") or 0) or None,
        "produto":                    raw.get("Product_Name"),
        "data_entrada":               data_entrada_str,
        "data_ultima_atividade":      _date(raw.get("Last_Activity_Time")),
        "data_fechamento_prevista":   _date(raw.get("Closing_Date")),
        "data_fechamento_real":       _date(raw.get("Modified_Time")) if stage in ("Ganho", "Perdido") else None,
        "dias_em_aberto":             dias_em_aberto,
        "synced_at":                  datetime.now(BRT).isoformat(),
        "source":                     "zoho-crm",
    }


def upsert_deals(conn, deals: list[dict], dry_run: bool = False) -> int:
    """UPSERT em lote na tabela deals. Retorna quantos foram inseridos/atualizados."""
    if not deals:
        return 0

    cols = [
        "zoho_id", "nome_lead", "email_lead", "telefone_lead",
        "closer", "sdr", "stage", "probabilidade",
        "valor_potencial", "produto",
        "data_entrada", "data_ultima_atividade",
        "data_fechamento_prevista", "data_fechamento_real",
        "dias_em_aberto", "synced_at", "source",
    ]
    rows = [tuple(d.get(c) for c in cols) for d in deals]

    sql = f"""
        INSERT INTO deals ({', '.join(cols)})
        VALUES %s
        ON CONFLICT (zoho_id) DO UPDATE SET
            {', '.join(f"{c} = EXCLUDED.{c}" for c in cols if c != "zoho_id")}
    """

    if dry_run:
        log.info("--dry-run: %d deals seriam upsertados.", len(rows))
        return len(rows)

    with conn.cursor() as cur:
        execute_values(cur, sql, rows, page_size=100)
    conn.commit()
    log.info("✓ %d deals upsertados na tabela deals.", len(rows))
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description="Sincroniza Zoho CRM deals → Supabase")
    parser.add_argument("--days", type=int, default=None,
                        help="Sincroniza apenas deals modificados nos últimos N dias (default: todos)")
    parser.add_argument("--dry-run", action="store_true",
                        help="Busca e parseia mas não salva no banco")
    parser.add_argument("--summary", action="store_true",
                        help="Imprime sumário do pipeline após sincronização")
    args = parser.parse_args()

    # Checar env vars
    for v in ("ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET", "ZOHO_REFRESH_TOKEN"):
        if not os.environ.get(v):
            log.error("Env var %s ausente. Configure em .env.local ou Secrets.", v)
            sys.exit(1)

    db_url = os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL")
    if not db_url:
        log.error("DATABASE_URL ausente.")
        sys.exit(1)

    # Filtro de data
    modified_since = None
    if args.days:
        since = datetime.now(BRT) - timedelta(days=args.days)
        modified_since = since.strftime("%Y-%m-%dT%H:%M:%S%z")
        log.info("Sincronizando deals modificados desde %s", modified_since)

    # Busca + parse
    raw_deals = fetch_deals(modified_since=modified_since)
    parsed = [parse_deal(d) for d in raw_deals]
    log.info("Deals parseados: %d abertos, %d ganhos, %d perdidos",
             sum(1 for d in parsed if d["stage"] not in ("Ganho", "Perdido")),
             sum(1 for d in parsed if d["stage"] == "Ganho"),
             sum(1 for d in parsed if d["stage"] == "Perdido"))

    # Salva
    conn = psycopg2.connect(db_url, connect_timeout=15)
    try:
        upsert_deals(conn, parsed, dry_run=args.dry_run)

        if args.summary and not args.dry_run:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT stage, COUNT(*) AS qtd, SUM(valor_potencial) AS total,
                           SUM(valor_potencial * probabilidade / 100.0) AS ponderado
                    FROM deals WHERE is_aberto
                    GROUP BY stage ORDER BY 2 DESC
                """)
                print("\nPipeline aberto por stage:")
                print(f"  {'Stage':<25} {'Qtd':>5} {'Valor':>14} {'Ponderado':>14}")
                print(f"  {'-'*25} {'-'*5} {'-'*14} {'-'*14}")
                for row in cur.fetchall():
                    stage, qtd, total, pond = row
                    print(f"  {stage:<25} {qtd:>5} R$ {float(total or 0):>11,.0f} R$ {float(pond or 0):>11,.0f}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
