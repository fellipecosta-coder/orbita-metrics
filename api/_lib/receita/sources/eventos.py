"""Fonte: Órbita Eventos Supabase — venda de ingresso (Guru) e pipeline contractual.

⚠️ FONTE SECUNDÁRIA (despriorizada — ver docs/FONTES.md): ingresso B2C conta no
faturamento global por decisão do PO, mas exibido rotulado; não é fluxo comercial.

V1 usa apenas `guru_transactions` (categoria 6 do MD — venda de ingresso B2C).

`comercial_sales` NÃO entra na V1 porque infla R$ por incluir
`aguardando_assinatura` (vimos R$ 4,4M de pipeline em maio/2026 vs R$ 2,8M
Slack realizado). Pra V1: pipeline-only é entendido como receita NÃO realizada.

Tabelas relevantes:
  guru_transactions — gross_cents, net_cents, status, confirmed_at, payment_method
  tickets           — source ('manual' = cortesia, 'guru' = paga, 'imported_csv')

Filtro NÃO-negociável: somar apenas `status='approved'`.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, asdict
from datetime import date
from typing import Optional, List

import httpx


@dataclass
class TransacaoGuru:
    transaction_id: str
    status: Optional[str]
    payment_method: Optional[str]
    gross_brl: float                  # cents → R$
    net_brl: float
    currency: Optional[str]
    confirmed_at: Optional[str]
    mes: Optional[str]                # YYYY-MM derivado de confirmed_at
    product_name: Optional[str]
    qty: Optional[int]
    event_id: Optional[str]

    def to_dict(self) -> dict:
        return asdict(self)


class EventosFetchError(RuntimeError):
    pass


def _credentials() -> tuple[str, str]:
    url = os.environ.get("EVENTOS_SUPABASE_URL", "").strip()
    key = os.environ.get("EVENTOS_SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        raise EventosFetchError(
            "EVENTOS_SUPABASE_URL / SERVICE_ROLE_KEY ausentes no ambiente"
        )
    return url.rstrip("/"), key


async def fetch_transacoes_guru(
    *,
    data_de: Optional[date] = None,
    data_ate: Optional[date] = None,
    apenas_aprovadas: bool = True,
    timeout: float = 20.0,
) -> List[TransacaoGuru]:
    """Lê `guru_transactions` com paginação (limit 1000 por página)."""
    base_url, key = _credentials()
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    out: List[TransacaoGuru] = []
    offset = 0
    page_size = 1000

    async with httpx.AsyncClient(timeout=timeout) as client:
        while True:
            params: list[tuple[str, str]] = [
                ("select", "guru_transaction_id,status,payment_method,gross_cents,net_cents,currency,confirmed_at,product_name,qty,event_id"),
                ("order", "confirmed_at.desc"),
                ("limit", str(page_size)),
                ("offset", str(offset)),
            ]
            if apenas_aprovadas:
                params.append(("status", "eq.approved"))
            if data_de:
                params.append(("confirmed_at", f"gte.{data_de.isoformat()}"))
            if data_ate:
                # confirmed_at é timestamptz — usar fim de dia
                params.append(("confirmed_at", f"lte.{data_ate.isoformat()}T23:59:59"))

            resp = await client.get(f"{base_url}/rest/v1/guru_transactions", headers=headers, params=params)
            if resp.status_code != 200:
                raise EventosFetchError(f"Guru HTTP {resp.status_code}: {resp.text[:300]}")
            rows = resp.json()
            if not rows:
                break
            for r in rows:
                conf = r.get("confirmed_at")
                out.append(TransacaoGuru(
                    transaction_id=r.get("guru_transaction_id") or "",
                    status=r.get("status"),
                    payment_method=r.get("payment_method"),
                    gross_brl=float(r.get("gross_cents") or 0) / 100.0,
                    net_brl=float(r.get("net_cents") or 0) / 100.0,
                    currency=r.get("currency"),
                    confirmed_at=conf,
                    mes=conf[:7] if conf else None,
                    product_name=r.get("product_name"),
                    qty=r.get("qty"),
                    event_id=r.get("event_id"),
                ))
            if len(rows) < page_size:
                break
            offset += page_size

    return out
