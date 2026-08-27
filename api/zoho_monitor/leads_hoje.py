"""
Diagnóstico de leads da Landing Page — deals criados hoje por Órbita Suporte.

Busca todos os deals criados hoje (00:00 BRT) pelo user "Órbita Suporte"
no Zoho CRM, que representa entradas automáticas via Landing Page.

Uso:
  python leads_hoje.py              # hoje
  python leads_hoje.py 2026-04-07   # data específica
  python leads_hoje.py semana       # semana corrente (seg-hoje)
"""

import os
import sys
import re
import time
import requests
from datetime import datetime, timezone, timedelta, date
from collections import defaultdict
from pathlib import Path

from dotenv import load_dotenv

_here = Path(__file__).resolve().parent
load_dotenv(_here / ".env")
load_dotenv(_here.parent / ".env")
load_dotenv(_here.parent.parent / ".env")

sys.path.insert(0, str(_here.parent))

from infrastructure.zoho_client import ZohoClient

# ── Config ───────────────────────────────────────────────────
BRT = timezone(timedelta(hours=-3))
ORBITA_SUPORTE_ID = "6001041000057230004"
ORBITA_SUPORTE_NAME = "Órbita Suporte"
PIPELINE_COMERCIAL = "Pipeline - Comercial"

SDRS = {
    "Julia Rocha", "Ana Carolina", "Lívia Souza",
    "Vitoria de Aguiar Camargo", "Vitória Camargo",
}

DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


# ── Zoho ─────────────────────────────────────────────────────

def fetch_deals(zoho, dt_from: str, dt_to: str, created_by_id: str = None) -> list[dict]:
    """Busca deals entre dt_from e dt_to. Filtra por Created_By se informado."""
    todos = []
    p = 1
    while True:
        criteria = (
            f"((Created_Time:greater_equal:{dt_from}T00:00:00-03:00)"
            f" and (Created_Time:less_equal:{dt_to}T23:59:59-03:00))"
        )
        try:
            resp = requests.get(
                f"{zoho._base_url}/Deals/search",
                headers=zoho._headers(),
                params={
                    "criteria": criteria, "page": p, "per_page": 200,
                    "fields": "id,Deal_Name,Stage,Owner,Created_Time,Telefone,Phone,"
                              "Pipeline,Tag,Funil,Created_By,Lead_Source",
                },
                timeout=30,
            )
            if not resp.text.strip():
                break
            lote = resp.json().get("data", [])
        except Exception as e:
            if "NO_CONTENT" in str(e) or "LIMIT_REACHED" in str(e):
                break
            raise
        if not lote:
            break
        todos.extend(lote)
        if len(lote) < 200:
            break
        p += 1
        time.sleep(0.3)

    deals = list({d["id"]: d for d in todos}.values())

    # Filtrar por Created_By
    if created_by_id:
        deals = [
            d for d in deals
            if isinstance(d.get("Created_By"), dict)
            and d["Created_By"].get("id") == created_by_id
        ]

    return deals


def owner_name(d: dict) -> str:
    o = d.get("Owner")
    return o.get("name", "") if isinstance(o, dict) else ""


def parse_brt(s) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(BRT)
    except:
        return None


# ── Relatório ────────────────────────────────────────────────

def gerar_relatorio(deals: list[dict], dt_from: date, dt_to: date):
    total = len(deals)

    print(f"\n{'='*65}")
    if dt_from == dt_to:
        dow = DIAS_SEMANA[dt_from.weekday()]
        print(f"  LEADS LANDING PAGE — {dt_from.strftime('%d/%m/%Y')} ({dow})")
    else:
        print(f"  LEADS LANDING PAGE — {dt_from.strftime('%d/%m')} a {dt_to.strftime('%d/%m/%Y')}")
    print(f"{'='*65}")
    print(f"  Created by: {ORBITA_SUPORTE_NAME}")
    print(f"  Total de leads: {total}")

    # Por pipeline
    by_pipe = defaultdict(int)
    for d in deals:
        pipe = d.get("Pipeline", "")
        if isinstance(pipe, dict):
            pipe = pipe.get("name", "")
        by_pipe[pipe or "(vazio)"] += 1

    if len(by_pipe) > 1:
        print(f"\n  Por Pipeline:")
        for pipe, n in sorted(by_pipe.items(), key=lambda x: -x[1]):
            print(f"    {pipe:<35} {n}")

    # Por funil
    by_funil = defaultdict(int)
    for d in deals:
        funil = d.get("Funil", "")
        if isinstance(funil, dict):
            funil = funil.get("name", "")
        by_funil[funil or "(vazio)"] += 1

    if len(by_funil) > 1:
        print(f"\n  Por Funil:")
        for funil, n in sorted(by_funil.items(), key=lambda x: -x[1]):
            print(f"    {funil:<35} {n}")

    # Por SDR (Owner)
    by_sdr = defaultdict(int)
    for d in deals:
        by_sdr[owner_name(d) or "(não atribuído)"] += 1

    print(f"\n  {'SDR':<26} {'Leads':>5}")
    print(f"  {'-'*35}")
    for sdr in sorted(by_sdr.keys(), key=lambda s: (s not in SDRS, -by_sdr[s])):
        marker = " *" if sdr in SDRS else ""
        print(f"  {sdr:<26} {by_sdr[sdr]:>5}{marker}")
    print(f"  {'-'*35}")
    print(f"  {'TOTAL':<26} {total:>5}")

    # Por dia (se período > 1 dia)
    if dt_from != dt_to:
        by_day = defaultdict(int)
        for d in deals:
            dt = parse_brt(d.get("Created_Time"))
            if dt:
                by_day[dt.date()] += 1

        print(f"\n  {'Dia':<18} {'Leads':>5}")
        print(f"  {'-'*25}")
        for day in sorted(by_day.keys()):
            dow = DIAS_SEMANA[day.weekday()]
            print(f"  {day.strftime('%d/%m')} ({dow})        {by_day[day]:>5}")
        print(f"  {'-'*25}")
        print(f"  {'TOTAL':<18} {total:>5}")

    # Por hora (se dia único)
    if dt_from == dt_to:
        by_hour = defaultdict(int)
        for d in deals:
            dt = parse_brt(d.get("Created_Time"))
            if dt:
                by_hour[dt.hour] += 1

        print(f"\n  Por faixa horária:")
        for h in sorted(by_hour.keys()):
            bar = "█" * by_hour[h]
            print(f"    {h:02d}h  {by_hour[h]:>3}  {bar}")

    print()


# ── Main ─────────────────────────────────────────────────────

def main():
    agora = datetime.now(BRT)

    if len(sys.argv) > 1:
        arg = sys.argv[1].lower()
        if arg == "semana":
            hoje = agora.date()
            dias_desde_seg = hoje.weekday()
            dt_from = hoje - timedelta(days=dias_desde_seg)
            dt_to = hoje
        elif arg == "ontem":
            dt_from = dt_to = (agora - timedelta(days=1)).date()
        else:
            dt_from = dt_to = date.fromisoformat(sys.argv[1])
    else:
        dt_from = dt_to = agora.date()

    print(f"\nBuscando deals de {dt_from} a {dt_to} (Created_By: {ORBITA_SUPORTE_NAME})...")
    zoho = ZohoClient()
    deals = fetch_deals(zoho, dt_from.isoformat(), dt_to.isoformat(), ORBITA_SUPORTE_ID)
    print(f"  {len(deals)} deals encontrados")

    if not deals:
        print("  Nenhum deal encontrado.")
        return

    gerar_relatorio(deals, dt_from, dt_to)


if __name__ == "__main__":
    main()
