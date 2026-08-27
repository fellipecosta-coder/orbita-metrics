"""Supabase client — HTTP puro (PostgREST).

Não adiciona dependência nova: usa apenas `requests`.
Faz upsert em `reunioes` e `reunioes_pontos` via PostgREST com
`Prefer: resolution=merge-duplicates` (idempotente por PK).

Env vars:
    SUPABASE_URL                — https://<project>.supabase.co
    SUPABASE_SERVICE_ROLE_KEY   — service_role (bypassa RLS — só backend)
"""

import os
import logging
from typing import Iterable

import requests

logger = logging.getLogger(__name__)

SUPABASE_URL_VAR = "SUPABASE_URL"
SUPABASE_SERVICE_ROLE_KEY_VAR = "SUPABASE_SERVICE_ROLE_KEY"


class SupabaseError(Exception):
    """Falha ao chamar a API do Supabase."""


def _config() -> tuple[str, str]:
    url = os.environ.get(SUPABASE_URL_VAR)
    key = os.environ.get(SUPABASE_SERVICE_ROLE_KEY_VAR)
    if not url or not key:
        raise SupabaseError(
            f"Env vars '{SUPABASE_URL_VAR}' e '{SUPABASE_SERVICE_ROLE_KEY_VAR}' são obrigatórias."
        )
    return url.rstrip("/"), key


def _headers(extra: dict | None = None) -> dict:
    _, key = _config()
    base = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    if extra:
        base.update(extra)
    return base


def upsert(table: str, rows: list[dict] | dict) -> None:
    """Upsert idempotente em `table` por PK (merge-duplicates)."""
    if not rows:
        return
    if isinstance(rows, dict):
        rows = [rows]

    url, _ = _config()
    resp = requests.post(
        f"{url}/rest/v1/{table}",
        headers=_headers(),
        json=rows,
        timeout=15,
    )
    if resp.status_code not in (200, 201, 204):
        raise SupabaseError(
            f"POST {table} retornou {resp.status_code}: {resp.text[:300]}"
        )


def delete_where(table: str, column: str, value: str) -> None:
    """DELETE FROM table WHERE column = value (exact match)."""
    url, _ = _config()
    resp = requests.delete(
        f"{url}/rest/v1/{table}",
        headers=_headers(),
        params={column: f"eq.{value}"},
        timeout=15,
    )
    if resp.status_code not in (200, 204):
        raise SupabaseError(
            f"DELETE {table} retornou {resp.status_code}: {resp.text[:300]}"
        )


def select(table: str, params: dict | None = None) -> list[dict]:
    """SELECT com filtros PostgREST (ex.: {'closer_sdr_id': 'eq.<id>'})."""
    url, _ = _config()
    resp = requests.get(
        f"{url}/rest/v1/{table}",
        headers=_headers({"Prefer": "count=none"}),
        params=params or {},
        timeout=15,
    )
    if resp.status_code != 200:
        raise SupabaseError(
            f"GET {table} retornou {resp.status_code}: {resp.text[:300]}"
        )
    return resp.json()
