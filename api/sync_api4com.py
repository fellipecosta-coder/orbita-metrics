"""Sync chamadas API4COM → Supabase.

Default: incremental, pega o intervalo --since/--until (ou últimas 26h se omitido)
e faz upsert em public.chamadas. Resolve sdr_id por email_atendente e lead_id
por to_telefone_normalizado.

Uso:
    python sync_api4com.py                                # últimas 26h
    python sync_api4com.py --since 2026-05-01 --until 2026-05-09
    python sync_api4com.py --dry-run                      # imprime, não escreve

Env requeridas:
    API4COM_TOKEN
    NEXT_PUBLIC_SUPABASE_URL  (ou SUPABASE_URL)
    SUPABASE_SERVICE_ROLE_KEY
"""

import argparse
import logging
import os
import sys
from datetime import datetime, timedelta, timezone

import requests

# permite rodar `python api/sync_api4com.py` ou `python sync_api4com.py` (cwd=api)
_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from infrastructure.api4com_client import Api4comClient
from shared_constants import API4COM_EMAIL_TO_USUARIO_ID, normalizar_telefone_br


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)


# ── Supabase REST helpers ─────────────────────────────────────────────

def _supabase_base():
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError(
            "NEXT_PUBLIC_SUPABASE_URL/SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios."
        )
    return url.rstrip("/"), key


def _sb_headers(key, prefer=None):
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def _fetch_lead_index(base, key, telefones_normalizados):
    """Resolve telefone normalizado → (lead_id, score_lead, funil) via leads.

    Faz batches de N telefones por request. Filtra por telefone (campo bruto
    do leads pode estar em wa.me/55..., +55 (...) etc); buscamos usando ilike
    em cada formato comum.
    """
    if not telefones_normalizados:
        return {}

    index = {}
    # buscar leads cujo `telefone` contém o número (sufixo 9 dígitos cobre 8/9
    # dígitos depois do DDD); fazemos por chunks pra não estourar URL
    chunk_size = 50
    fones = list(telefones_normalizados)
    for i in range(0, len(fones), chunk_size):
        chunk = fones[i : i + chunk_size]
        # filtro OR: telefone ilike *DDD9XXXX* — usar últimos 9 dígitos do número
        # captura tanto wa.me/55DDD como (DDD) -- variantes não importam pois
        # o sufixo (DDD + 9 dígitos final) é único o suficiente
        ors = []
        for fone in chunk:
            if not fone:
                continue
            # tail = últimos 9 dígitos (cobertura: DDD+9 ou DDD+8 com 9 prefix)
            tail = fone[-9:] if len(fone) >= 9 else fone
            ors.append(f"telefone.ilike.*{tail}*")
        if not ors:
            continue
        url = f"{base}/rest/v1/leads"
        params = {
            "select": "id,telefone,score_lead,funil",
            "or": "(" + ",".join(ors) + ")",
            "limit": "5000",
        }
        resp = requests.get(url, headers=_sb_headers(key), params=params, timeout=30)
        resp.raise_for_status()
        for row in resp.json():
            tel_norm = normalizar_telefone_br(row.get("telefone"))
            if not tel_norm:
                continue
            # primeiro lead encontrado por telefone vence (PostgREST não garante
            # ordem; pra ranking determinístico melhorar depois com `order=data.desc`)
            if tel_norm not in index:
                index[tel_norm] = {
                    "id": row.get("id"),
                    "score": row.get("score_lead"),
                    "funil": row.get("funil"),
                }
    return index


def _upsert_chamadas(base, key, rows, dry_run=False):
    if not rows:
        logger.info("Nenhuma chamada pra upsert.")
        return 0
    if dry_run:
        logger.info("[dry-run] %d chamadas seriam upserted. Amostra: %s", len(rows), rows[0])
        return len(rows)

    url = f"{base}/rest/v1/chamadas"
    headers = _sb_headers(key, prefer="resolution=merge-duplicates,return=minimal")
    # batches de 500
    total = 0
    for i in range(0, len(rows), 500):
        batch = rows[i : i + 500]
        resp = requests.post(url, headers=headers, json=batch, timeout=60)
        if resp.status_code >= 400:
            raise RuntimeError(f"Supabase upsert falhou {resp.status_code}: {resp.text}")
        total += len(batch)
    return total


# ── Mapeamento + sync ─────────────────────────────────────────────────

def _to_row(call, lead_index):
    email = (call.get("email") or "").lower().strip() or None
    sdr_id = API4COM_EMAIL_TO_USUARIO_ID.get(email) if email else None
    to_norm = normalizar_telefone_br(call.get("to"))
    duration = int(call.get("duration") or 0)

    lead = lead_index.get(to_norm) if to_norm else None

    return {
        "id": call["id"],
        "started_at": call.get("started_at"),
        "ended_at": call.get("ended_at"),
        "duration": duration,
        "call_type": call.get("call_type") or "outbound",
        "hangup_cause": call.get("hangup_cause"),
        "atendida": duration > 0,
        "email_atendente": email,
        "sdr_id": sdr_id,
        "sdr": None,  # nome canônico vem do trigger ou de uma resolução SQL extra
        "from_ramal": call.get("from"),
        "to_telefone": call.get("to"),
        "to_telefone_normalizado": to_norm,
        "lead_id": (lead or {}).get("id"),
        "lead_score": (lead or {}).get("score"),
        "lead_funil": (lead or {}).get("funil"),
        "minute_price": call.get("minute_price"),
        "call_price": call.get("call_price"),
        "record_url": call.get("record_url"),
        "metadata": call.get("metadata") or {},
        "source_payload": call,
    }


def _resolve_sdr_names(base, key, sdr_ids):
    """Busca nome canônico em usuarios.id para snapshot."""
    if not sdr_ids:
        return {}
    url = f"{base}/rest/v1/usuarios"
    ids = ",".join(f'"{i}"' for i in sdr_ids)
    params = {"select": "id,nome", "id": f"in.({ids})"}
    resp = requests.get(url, headers=_sb_headers(key), params=params, timeout=30)
    resp.raise_for_status()
    return {r["id"]: r["nome"] for r in resp.json()}


def run(since=None, until=None, dry_run=False):
    if since is None and until is None:
        until = datetime.now(timezone.utc)
        since = until - timedelta(hours=26)
    elif since is None:
        since = until - timedelta(days=1)
    elif until is None:
        until = datetime.now(timezone.utc)

    logger.info("Período: %s → %s (UTC)", since.isoformat(), until.isoformat())

    base, key = (None, None) if dry_run and not os.getenv("SUPABASE_SERVICE_ROLE_KEY") else _supabase_base()

    client = Api4comClient()
    calls = list(client.list_calls(started_gte=since, started_lte=until))
    logger.info("API4COM: %d chamadas no período.", len(calls))

    # batch lookup de leads por telefone
    fones = {normalizar_telefone_br(c.get("to")) for c in calls}
    fones.discard(None)
    if base and key:
        lead_index = _fetch_lead_index(base, key, fones)
    else:
        lead_index = {}
    logger.info("Leads casados por telefone: %d/%d números distintos.", len(lead_index), len(fones))

    rows = [_to_row(c, lead_index) for c in calls]

    # snapshot do nome canônico SDR
    sdr_ids = {r["sdr_id"] for r in rows if r["sdr_id"]}
    if base and key and sdr_ids:
        names = _resolve_sdr_names(base, key, sdr_ids)
        for r in rows:
            if r["sdr_id"] in names:
                r["sdr"] = names[r["sdr_id"]]

    n = _upsert_chamadas(base, key, rows, dry_run=dry_run) if base else len(rows)
    logger.info("Upsert: %d chamadas (dry-run=%s).", n, dry_run)
    return n


def _parse_iso(s):
    if not s:
        return None
    if "T" in s:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    # YYYY-MM-DD: assume start-of-day UTC
    return datetime.fromisoformat(s).replace(tzinfo=timezone.utc)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--since", help="ISO date/datetime (UTC). Default: now-26h.")
    p.add_argument("--until", help="ISO date/datetime (UTC). Default: now.")
    p.add_argument("--dry-run", action="store_true", help="Não escreve no Supabase.")
    args = p.parse_args(argv)
    run(since=_parse_iso(args.since), until=_parse_iso(args.until), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
