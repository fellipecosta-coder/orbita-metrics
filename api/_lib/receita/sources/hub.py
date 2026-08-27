"""Fonte: Hub Trilha Supabase — renovações/ascensões (categorias 3-4 do MD).

Hub Trilha é o sistema de CS. A tabela `renewals` (33 cols) é a fonte
canônica de renovações e ascensões — esses fluxos NÃO passam pelo Slack
#novas-vendas.

V1 lê via Supabase REST API (PostgREST) com service_role key. Sem RLS
(server-side only). 76 linhas observadas em 2026-06-02 — universo pequeno
mas já é a fonte de verdade.

Tabelas relevantes:
  renewals — produto, tipo (renovacao/ascensao/renovacao_atm), montante,
             receita, data_renovacao, numero_ciclo, status (completa/incompleta/cancelada)

Filtro NÃO-negociável: somar apenas `status='completa'`.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, asdict
from datetime import date
from typing import Optional, List

import httpx


# ---------------------------------------------------------------------------
# Tipos
# ---------------------------------------------------------------------------

@dataclass
class RenovacaoHub:
    id: str
    produto: Optional[str]
    tipo: Optional[str]               # 'renovacao' | 'ascensao' | 'renovacao_atm'
    montante: float
    receita: float
    data_renovacao: Optional[str]     # YYYY-MM-DD
    mes: Optional[str]                # YYYY-MM (derivado)
    numero_ciclo: Optional[int]
    forma_pagamento: Optional[str]
    status: Optional[str]

    def to_dict(self) -> dict:
        return asdict(self)


class HubFetchError(RuntimeError):
    pass


# ---------------------------------------------------------------------------
# Fetch
# ---------------------------------------------------------------------------

def _credentials() -> tuple[str, str]:
    url = os.environ.get("PRODUTO_SUPABASE_URL", "").strip()
    key = os.environ.get("PRODUTO_SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        raise HubFetchError(
            "PRODUTO_SUPABASE_URL / SERVICE_ROLE_KEY ausentes no ambiente"
        )
    return url.rstrip("/"), key


async def fetch_renovacoes(
    *,
    data_de: Optional[date] = None,
    data_ate: Optional[date] = None,
    apenas_completas: bool = True,
    timeout: float = 15.0,
) -> List[RenovacaoHub]:
    """Lê `renewals` da Hub Trilha com filtros opcionais.

    Args:
        data_de: data_renovacao >= data_de (None = sem filtro inferior).
        data_ate: data_renovacao <= data_ate.
        apenas_completas: filtra `status='completa'` (padrão; manter True).
        timeout: timeout HTTP.

    Returns:
        Lista de `RenovacaoHub` ordenada por data desc.
    """
    base_url, key = _credentials()
    params: list[tuple[str, str]] = [
        ("select", "id,produto,tipo,montante,receita,data_renovacao,numero_ciclo,forma_pagamento,status"),
        ("order", "data_renovacao.desc"),
        ("limit", "5000"),
    ]
    if apenas_completas:
        params.append(("status", "eq.completa"))
    if data_de:
        params.append(("data_renovacao", f"gte.{data_de.isoformat()}"))
    if data_ate:
        params.append(("data_renovacao", f"lte.{data_ate.isoformat()}"))

    headers = {"apikey": key, "Authorization": f"Bearer {key}"}

    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.get(f"{base_url}/rest/v1/renewals", headers=headers, params=params)
        if resp.status_code != 200:
            raise HubFetchError(f"Hub renewals HTTP {resp.status_code}: {resp.text[:300]}")
        data = resp.json()

    out: List[RenovacaoHub] = []
    for r in data:
        dr = r.get("data_renovacao")
        out.append(RenovacaoHub(
            id=r.get("id") or "",
            produto=r.get("produto"),
            tipo=r.get("tipo"),
            montante=float(r.get("montante") or 0),
            receita=float(r.get("receita") or 0),
            data_renovacao=dr,
            mes=dr[:7] if dr else None,
            numero_ciclo=r.get("numero_ciclo"),
            forma_pagamento=r.get("forma_pagamento"),
            status=r.get("status"),
        ))
    return out
