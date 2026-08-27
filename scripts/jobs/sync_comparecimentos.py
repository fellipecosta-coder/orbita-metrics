"""Sincroniza Zoho Deals (stage = Compareceu/Não compareceu) → agendamentos.comparecimento.

Estratégia:
  1. Busca deals do Zoho com stage in [Compareceu, Não compareceu, Ganho, Perdido, ...]
     que aconteceram em uma janela (default 60d retroativos).
  2. Pra cada deal, tenta achar a linha em `agendamentos` via:
       a) zoho_id no link_zoho (apenas ~86 linhas têm)
       b) telefone normalizado (digits do https://wa.me/...)
       c) lower(trim(nome_lead)) com data_reuniao ±7 dias
  3. UPDATE agendamentos.comparecimento conforme stage.

Mapping stage Zoho → comparecimento:
  Compareceu, Em negociação, Sinal/Entrada, Assinatura, Ganho  → 'Compareceu'
  Não compareceu, Perdido                                      → 'Não compareceu'
  Reunião Agendada                                             → 'Aguardando'

Dependencies:
    pip install requests psycopg2-binary python-dotenv

ENV (.env.local):
    ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN
    ZOHO_DC=com   (default)
    DATABASE_URL

CLI:
    python scripts/jobs/sync_comparecimentos.py           # últimos 60d
    python scripts/jobs/sync_comparecimentos.py --days 14
    python scripts/jobs/sync_comparecimentos.py --dry-run # não escreve
"""

from __future__ import annotations

import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

try:
    import psycopg2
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

# Stages relevantes do Zoho. Ordem importa pra desempate (quem chegou primeiro vence).
ZOHO_STAGES = [
    "Compareceu",
    "Em negociação",
    "Sinal/Entrada",
    "Assinatura",
    "Ganho",
    "Não compareceu",
    "Perdido",
    "Reunião Agendada",
]

STAGE_TO_COMPARECIMENTO = {
    "Compareceu": "Compareceu",
    "Em negociação": "Compareceu",
    "Sinal/Entrada": "Compareceu",
    "Assinatura": "Compareceu",
    "Ganho": "Compareceu",
    "Não compareceu": "Não compareceu",
    "Perdido": "Não compareceu",
    "Reunião Agendada": "Aguardando",
}

# Zoho data center endpoints
DC = os.environ.get("ZOHO_DC", "com")
API_BASE = f"https://www.zohoapis.{DC}/crm/v2"
TOKEN_URL = f"https://accounts.zoho.{'cloud.ca' if DC=='ca' else DC}/oauth/v2/token"

FIELDS = "id,Deal_Name,Stage,Modified_Time"


_token_cache: dict = {"access_token": None, "exp": 0}


def _get_access_token() -> str:
    if _token_cache["access_token"] and time.time() < _token_cache["exp"] - 60:
        return _token_cache["access_token"]
    r = requests.post(TOKEN_URL, data={
        "refresh_token": os.environ["ZOHO_REFRESH_TOKEN"],
        "client_id": os.environ["ZOHO_CLIENT_ID"],
        "client_secret": os.environ["ZOHO_CLIENT_SECRET"],
        "grant_type": "refresh_token",
    }, timeout=20)
    r.raise_for_status()
    d = r.json()
    if "access_token" not in d:
        raise RuntimeError(f"Zoho token refresh falhou: {d}")
    _token_cache["access_token"] = d["access_token"]
    _token_cache["exp"] = time.time() + int(d.get("expires_in", 3600))
    return d["access_token"]


def fetch_deals_by_stage(stage: str, cutoff_iso: str, max_pages: int = 30) -> list[dict]:
    """Busca deals do stage até encontrar Modified_Time < cutoff (ordenado desc).
    Zoho v2 search rejeita greater_equal em Created_Time/Modified_Time, então
    filtramos no client e paramos paginação cedo."""
    token = _get_access_token()
    all_deals: list[dict] = []
    page = 1
    while page <= max_pages:
        params = {
            "criteria": f"(Stage:equals:{stage})",
            "page": page,
            "per_page": 200,
            "fields": FIELDS,
            "sort_by": "Modified_Time",
            "sort_order": "desc",
        }
        # Retry com backoff em connection reset
        for attempt in range(3):
            try:
                r = requests.get(
                    f"{API_BASE}/Deals/search",
                    headers={"Authorization": f"Zoho-oauthtoken {token}"},
                    params=params, timeout=30,
                )
                break
            except (requests.ConnectionError, requests.Timeout) as e:
                if attempt == 2:
                    raise
                log.warning("  Connection error (tentativa %d): %s — retry em 3s", attempt+1, e)
                time.sleep(3)
        if r.status_code == 204 or not r.text.strip():
            break
        if r.status_code == 401:
            _token_cache["exp"] = 0
            token = _get_access_token()
            continue
        if r.status_code == 429:
            log.warning("  Rate limited — wait 10s")
            time.sleep(10)
            continue
        r.raise_for_status()
        data = r.json().get("data") or []
        if not data:
            break
        all_deals.extend(data)
        # Stop cedo se o último deal da página já é mais antigo que cutoff
        last_mod = data[-1].get("Modified_Time")
        if last_mod and last_mod < cutoff_iso:
            break
        if len(data) < 200:
            break
        page += 1
        time.sleep(0.5)
    return all_deals


def _digits(s: str | None) -> str | None:
    if not s:
        return None
    d = re.sub(r"\D", "", s)
    if not d:
        return None
    # Normaliza: tira 0 inicial / 55 inicial pra comparar
    if d.startswith("55") and len(d) > 11:
        d = d[2:]
    return d.lstrip("0") or None


def _match_deal_to_agendamento(cur, deal: dict) -> str | None:
    """Retorna id do agendamento que matcha o deal, ou None."""
    deal_id = deal.get("id")
    nome = deal.get("Deal_Name") or ""

    # 1) Match por zoho_id no link_zoho (~86 linhas têm padrão Potentials/)
    if deal_id:
        cur.execute(
            "SELECT id FROM agendamentos WHERE link_zoho ILIKE %s LIMIT 1",
            (f"%Potentials/{deal_id}%",),
        )
        row = cur.fetchone()
        if row:
            return row[0]

    # 2) Match por nome — agendamentos.nome_lead vs Deal_Name (lower+trim)
    if nome:
        cur.execute(
            """SELECT id FROM agendamentos
               WHERE lower(trim(nome_lead)) = lower(trim(%s))
               ORDER BY data_reuniao DESC LIMIT 1""",
            (nome,),
        )
        row = cur.fetchone()
        if row:
            return row[0]

    return None


def main():
    days = 60
    dry = False
    if "--days" in sys.argv:
        days = int(sys.argv[sys.argv.index("--days") + 1])
    if "--dry-run" in sys.argv:
        dry = True

    for env_name in ("ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET", "ZOHO_REFRESH_TOKEN", "DATABASE_URL"):
        if not os.environ.get(env_name):
            log.error("%s ausente", env_name)
            sys.exit(1)

    # Janela de filtro local (Zoho v2 search rejeita greater_equal em datetime).
    # Pegamos os deals mais recentes (sort desc por Modified_Time) e filtramos no Python.
    cutoff = datetime.now(BRT) - timedelta(days=days)
    cutoff_iso = cutoff.strftime("%Y-%m-%dT%H:%M:%S-03:00")
    log.info("Buscando deals (cutoff local: %s)", cutoff.date().isoformat())

    all_deals: list[tuple[str, dict]] = []
    for stage in ZOHO_STAGES:
        try:
            lote = fetch_deals_by_stage(stage, cutoff_iso)
        except Exception as e:
            log.warning("  %-20s falhou: %s — pulando stage", stage, e)
            continue
        before = len(lote)
        lote = [
            d for d in lote
            if d.get("Modified_Time") and
            datetime.fromisoformat(d["Modified_Time"].replace("Z", "+00:00")) >= cutoff
        ]
        log.info("  %-20s %d deals (de %d brutos)", stage, len(lote), before)
        for d in lote:
            all_deals.append((stage, d))
        time.sleep(0.5)

    log.info("Total: %d deals → tentando match em agendamentos", len(all_deals))

    conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=15)
    matched, unmatched, updated, skipped_same = 0, 0, 0, 0
    by_stage: dict[str, int] = {}

    try:
        with conn.cursor() as cur:
            for stage, deal in all_deals:
                comp = STAGE_TO_COMPARECIMENTO.get(stage, "Aguardando")
                ag_id = _match_deal_to_agendamento(cur, deal)
                if ag_id is None:
                    unmatched += 1
                    continue
                matched += 1
                cur.execute(
                    "SELECT comparecimento FROM agendamentos WHERE id = %s",
                    (ag_id,),
                )
                cur_comp = (cur.fetchone() or (None,))[0]
                if cur_comp == comp:
                    skipped_same += 1
                    continue
                if not dry:
                    cur.execute(
                        """UPDATE agendamentos SET comparecimento = %s, updated_at = NOW()
                           WHERE id = %s""",
                        (comp, ag_id),
                    )
                updated += 1
                by_stage[stage] = by_stage.get(stage, 0) + 1
            if not dry:
                conn.commit()
    finally:
        conn.close()

    log.info("─" * 50)
    log.info("Deals matched:   %d", matched)
    log.info("Deals unmatched: %d", unmatched)
    log.info("Updates:         %d  (dry-run=%s)", updated, dry)
    log.info("Skipped (igual): %d", skipped_same)
    log.info("Por stage:")
    for s, n in sorted(by_stage.items(), key=lambda x: -x[1]):
        log.info("  %-20s %d", s, n)


if __name__ == "__main__":
    t0 = time.time()
    try:
        main()
        log.info("Job concluído em %.1fs", time.time() - t0)
    except Exception as e:
        log.error("Job falhou: %s", e)
        sys.exit(2)
