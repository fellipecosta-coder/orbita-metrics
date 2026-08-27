"""Sincroniza deals Zoho Stage=Ganho → tabela vendas.

⚠️ FONTE SECUNDÁRIA (despriorizada — ver docs/FONTES.md): Zoho NÃO é autoritativo.
O closer canônico vem do NOME (usuario_aliases/f_pessoa_clean); o closer_id daqui é só
enriquecimento. Não construir feature nova sobre Zoho.

Estratégia:
  1. Search Zoho Deals com Stage=Ganho, ordenado por Modified_Time desc.
  2. Filtra localmente por janela (default 60d desde Data_e_hora_de_compra
     ou Modified_Time como fallback — Closing_Date vem vazio em todos).
  3. Enriquece via GET /Deals/{id} pra pegar campos custom (Oferta,
     Tipo_de_Venda, Forma_de_pagamento) que /search não retorna.
  4. UPSERT em `vendas` usando `id = deal.id` (zoho_id numeric 19-dig).

Dependencies:
    pip install requests psycopg2-binary python-dotenv

ENV (.env.local ou GitHub secrets):
    ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN
    ZOHO_DC=com   (default)
    DATABASE_URL

CLI:
    python scripts/jobs/sync_zoho_vendas.py            # últimos 60d
    python scripts/jobs/sync_zoho_vendas.py --days 14
    python scripts/jobs/sync_zoho_vendas.py --dry-run  # não escreve
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _sync_common import canonical_closer, canonical_sdr, canonical_produto  # lógica canônica compartilhada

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

DC = os.environ.get("ZOHO_DC", "com")
API_BASE = f"https://www.zohoapis.{DC}/crm/v2"
TOKEN_URL = f"https://accounts.zoho.{'cloud.ca' if DC == 'ca' else DC}/oauth/v2/token"

# Campos retornados pelo /search (subset estável). Demais vêm via /Deals/{id}.
SEARCH_FIELDS = "id,Deal_Name,Stage,Amount,Owner,Modified_Time,Created_Time,Funil,Pipeline"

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


def _zoho_get(path: str, params: dict | None = None) -> requests.Response:
    """GET com retry em 401 (token expirado), 429 (rate) e network errors."""
    last_err: Exception | None = None
    for attempt in range(5):
        try:
            token = _get_access_token()
            r = requests.get(
                f"{API_BASE}{path}",
                headers={"Authorization": f"Zoho-oauthtoken {token}"},
                params=params or {},
                timeout=60,
            )
            if r.status_code == 401:
                _token_cache["exp"] = 0
                continue
            if r.status_code == 429:
                log.warning("  Rate limited — wait 10s")
                time.sleep(10)
                continue
            return r
        except (requests.ConnectionError, requests.Timeout) as e:
            last_err = e
            wait = 2 ** attempt  # 1, 2, 4, 8, 16s
            log.warning("  Network %s (tentativa %d) — retry em %ds: %s",
                        type(e).__name__, attempt + 1, wait, str(e)[:80])
            time.sleep(wait)
            continue
    if last_err:
        raise last_err
    return r  # type: ignore[return-value]


def fetch_ganho_deals(cutoff_dt: datetime, max_pages: int = 50) -> list[dict]:
    """Lista deals Stage=Ganho até Modified_Time < cutoff."""
    cutoff_iso = cutoff_dt.strftime("%Y-%m-%dT%H:%M:%S-03:00")
    deals: list[dict] = []
    page = 1
    while page <= max_pages:
        params = {
            "criteria": "(Stage:equals:Ganho)",
            "page": page,
            "per_page": 200,
            "fields": SEARCH_FIELDS,
            "sort_by": "Modified_Time",
            "sort_order": "desc",
        }
        r = _zoho_get("/Deals/search", params)
        if r.status_code == 204 or not r.text.strip():
            break
        r.raise_for_status()
        data = r.json().get("data") or []
        if not data:
            break
        deals.extend(data)
        last_mod = data[-1].get("Modified_Time")
        if last_mod and last_mod < cutoff_iso:
            break
        if len(data) < 200:
            break
        page += 1
        time.sleep(0.5)
    # Filter strict no client (Modified_Time >= cutoff)
    filtered = [
        d for d in deals
        if d.get("Modified_Time") and
        datetime.fromisoformat(d["Modified_Time"].replace("Z", "+00:00")) >= cutoff_dt
    ]
    return filtered


# Cache enrich por sessão (evita re-fetch caso o mesmo deal apareça 2x)
_enrich_cache: dict[str, dict] = {}


def enrich_deal(deal_id: str) -> dict:
    """Busca campos completos do deal via /Deals/{id}. Cache em memória."""
    if deal_id in _enrich_cache:
        return _enrich_cache[deal_id]
    r = _zoho_get(f"/Deals/{deal_id}")
    if r.status_code != 200:
        log.warning("  enrich %s falhou: %s", deal_id, r.status_code)
        _enrich_cache[deal_id] = {}
        return {}
    data = r.json().get("data") or []
    full = data[0] if data else {}
    _enrich_cache[deal_id] = full
    time.sleep(0.2)  # ser educado com a API
    return full


def _parse_dt(s: str | None) -> str | None:
    """ISO datetime/date Zoho → date string YYYY-MM-DD."""
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt.astimezone(BRT).date().isoformat()
    except (ValueError, TypeError):
        return None


def _owner_name(deal: dict) -> str | None:
    o = deal.get("Owner")
    if isinstance(o, dict):
        return o.get("name") or o.get("full_name")
    return None


def _person_name(v) -> str | None:
    """Zoho user lookup vem como dict {name, id, email} ou null."""
    if isinstance(v, dict):
        return v.get("name") or v.get("full_name")
    return None


QUALIFICACAO_VALIDAS = {"Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado", "Sem ScoreLead"}


def _normalize_qualificacao(v: str | None) -> str | None:
    if not v:
        return None
    s = v.strip()
    if s in QUALIFICACAO_VALIDAS:
        return s
    low = s.lower()
    if "muito" in low:
        return "Muito Qualificado"
    if "semi" in low or "desqua" in low:
        return "Semi Desqualificado"
    if "neutro" in low:
        return "Neutro"
    if "qualif" in low:
        return "Qualificado"
    return None  # vai cair no default DB ("Sem ScoreLead")


def _link_zoho(deal_id: str) -> str:
    return f"https://crm.zoho.com/crm/org836031329/tab/Potentials/{deal_id}"


ZOHO_TO_PRODUTO = {
    "PDA PRO": "PDA Pro",
    "PDA STARTER": "PDA Starter",
    "AURORA": "AUR",  # CHECK constraint da tabela vendas usa "AUR"
    "MENTORIA ANUAL": "Mentoria Anual",
}


def _normalize_produto(v: str | None) -> str | None:
    """Produto canônico via autoridade única (_sync_common.canonical_produto).
    ZOHO_TO_PRODUTO cobre códigos de oferta do Zoho; o resultado passa pelo
    canônico (ex.: AUR→Aurora). None → row pulada (CHECK)."""
    if not v:
        return None
    mapped = ZOHO_TO_PRODUTO.get(v.strip().upper())
    return canonical_produto(mapped or v)


PAGAMENTO_VALIDOS = {"Pix", "Pix + Recorrência", "Cartão de Crédito", "Recorrência"}


def _normalize_pagamento(v: str | None) -> str | None:
    if not v:
        return None
    s = v.strip()
    if s in PAGAMENTO_VALIDOS:
        return s
    low = s.lower()
    if ("pix" in low and ("rec" in low or "+" in low)):
        return "Pix + Recorrência"
    if low.startswith("pix"):
        return "Pix"
    if "cart" in low or "crédit" in low or "credit" in low:
        return "Cartão de Crédito"
    if "recor" in low:
        return "Recorrência"
    return None


def deal_to_row(deal_search: dict, deal_full: dict) -> dict | None:
    deal_id = deal_search.get("id") or deal_full.get("id")
    if not deal_id:
        return None
    data_compra = _parse_dt(deal_full.get("Data_e_hora_de_compra")) or _parse_dt(deal_search.get("Modified_Time"))
    if not data_compra:
        return None
    nome = (deal_search.get("Deal_Name") or deal_full.get("Deal_Name") or "").strip()
    if not nome:
        return None

    amount = deal_search.get("Amount") or deal_full.get("Amount") or 0
    try:
        amount_num = float(amount) if amount is not None else 0.0
    except (TypeError, ValueError):
        amount_num = 0.0

    produto = _normalize_produto(deal_full.get("Oferta") or deal_full.get("Produto_NOVO"))
    if not produto:
        return None  # CHECK constraint vai rejeitar
    # Campo real no Zoho é "M_todo_de_Pagamento" (mangled de "Método de Pagamento").
    # "Forma_de_pagamento" vem null em quase todos os deals.
    pagamento_raw = (
        deal_full.get("M_todo_de_Pagamento")
        or deal_full.get("Forma_de_pagamento")
        or deal_full.get("formadepagamento_preferida")
    )
    forma_pagamento = _normalize_pagamento(pagamento_raw)
    if not forma_pagamento:
        return None  # NOT NULL + CHECK — sem fallback seguro

    sdr = _person_name(deal_full.get("Executiva_de_Pre_Vendas"))
    qualificacao = _normalize_qualificacao(deal_full.get("Pontua_o_do_Lead"))

    return {
        "id": str(deal_id),
        "data_fechamento": data_compra,
        "nome_lead": nome[:200],
        "produto": produto,
        "forma_pagamento": forma_pagamento,
        "receita": amount_num,
        "montante": amount_num,  # Zoho.Amount mistura os dois; ajuste manual se necessário
        "closer": canonical_closer(_owner_name(deal_search) or _owner_name(deal_full)),
        "sdr": canonical_sdr(sdr),
        "qualificacao_marketing": qualificacao,
        "funil": deal_search.get("Funil") or deal_full.get("Funil"),
        "link_zoho": _link_zoho(str(deal_id)),
        "source_payload": json.dumps({"search": deal_search, "full": deal_full}, default=str),
    }


def upsert_rows(conn, rows: list[dict], dry: bool) -> tuple[int, int]:
    inserted = 0
    updated = 0
    with conn.cursor() as cur:
        for r in rows:
            cur.execute("SELECT 1 FROM vendas WHERE id = %s", (r["id"],))
            exists = cur.fetchone() is not None
            if dry:
                inserted += (0 if exists else 1)
                updated += (1 if exists else 0)
                continue
            if exists:
                cur.execute("""
                    UPDATE vendas SET
                      data_fechamento = %s,
                      nome_lead = %s,
                      produto = %s,
                      forma_pagamento = %s,
                      receita = %s,
                      montante = %s,
                      closer = COALESCE(%s, closer),
                      sdr = COALESCE(%s, sdr),
                      qualificacao_marketing = COALESCE(%s, qualificacao_marketing),
                      funil = COALESCE(%s, funil),
                      link_zoho = COALESCE(%s, link_zoho),
                      source_payload = %s::jsonb,
                      updated_at = NOW()
                    WHERE id = %s
                """, (
                    r["data_fechamento"], r["nome_lead"], r["produto"], r["forma_pagamento"],
                    r["receita"], r["montante"], r["closer"], r["sdr"],
                    r["qualificacao_marketing"], r["funil"], r["link_zoho"],
                    r["source_payload"], r["id"],
                ))
                updated += 1
            else:
                cur.execute("""
                    INSERT INTO vendas
                      (id, data_fechamento, nome_lead, produto, forma_pagamento,
                       receita, montante, closer, sdr, qualificacao_marketing,
                       funil, link_zoho, source_payload, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, NOW(), NOW())
                """, (
                    r["id"], r["data_fechamento"], r["nome_lead"], r["produto"],
                    r["forma_pagamento"], r["receita"], r["montante"], r["closer"],
                    r["sdr"], r["qualificacao_marketing"], r["funil"], r["link_zoho"],
                    r["source_payload"],
                ))
                inserted += 1
        if not dry:
            conn.commit()
    return inserted, updated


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

    cutoff = datetime.now(BRT) - timedelta(days=days)
    log.info("Buscando deals Stage=Ganho com Modified_Time >= %s (janela %dd)",
             cutoff.date().isoformat(), days)
    deals = fetch_ganho_deals(cutoff)
    log.info("  → %d deals retornados pelo Zoho", len(deals))

    # Checkpoint a cada N deals: faz upsert e libera o batch da memória.
    # Garante que timeout de rede no meio do enrich não perde tudo.
    BATCH = 100
    conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=15)
    inserted_total = updated_total = enrich_fail = skipped_invalid = 0
    try:
        batch: list[dict] = []
        for i, d in enumerate(deals, start=1):
            try:
                full = enrich_deal(str(d["id"]))
            except (requests.ConnectionError, requests.Timeout) as e:
                log.warning("  enrich %s falhou após retries: %s", d.get("id"), e)
                full = {}
                enrich_fail += 1
            if not full:
                enrich_fail += 1
            row = deal_to_row(d, full)
            if row:
                batch.append(row)
            else:
                skipped_invalid += 1
            if len(batch) >= BATCH:
                ins, upd = upsert_rows(conn, batch, dry)
                inserted_total += ins
                updated_total += upd
                log.info("  checkpoint: %d/%d enriched | inserted=%d updated=%d (batch)",
                         i, len(deals), ins, upd)
                batch = []
        if batch:
            ins, upd = upsert_rows(conn, batch, dry)
            inserted_total += ins
            updated_total += upd
        log.info("✓ upserted %d (inserted=%d updated=%d) skipped_invalid=%d enrich_fail=%d dry=%s",
                 inserted_total + updated_total, inserted_total, updated_total,
                 skipped_invalid, enrich_fail, dry)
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
