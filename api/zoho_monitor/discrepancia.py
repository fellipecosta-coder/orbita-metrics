"""
Diagnóstico de discrepância numérica entre Google Sheets (Leads) e Zoho CRM (Deals).

Identifica leads presentes na planilha mas ausentes no Zoho e vice-versa,
agrupando por SDR e motivo provável (Sem Negócio, pipeline diferente, etc).

Uso:
  python discrepancia.py                # hoje
  python discrepancia.py 2026-04-07     # data específica
  python discrepancia.py 2026-04-01 2026-04-07  # período
"""

import os
import sys
import re
import json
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

import gspread
from oauth2client.service_account import ServiceAccountCredentials
from infrastructure.zoho_client import ZohoClient

# ── Config ───────────────────────────────────────────────────
BRT = timezone(timedelta(hours=-3))
SHEET_ID = "1DemoOrbitaPlanilhaFicticiaExemplo000000000"
SHEET_TAB = "Leads"
DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


# ── Google Sheets ────────────────────────────────────────────

def _get_sheet_client():
    creds_json = os.environ.get("GOOGLE_CREDENTIALS", "")
    if not creds_json:
        raise RuntimeError("GOOGLE_CREDENTIALS não configurada")
    creds_dict = json.loads(creds_json)
    scope = [
        "https://spreadsheets.google.com/feeds",
        "https://www.googleapis.com/auth/drive",
    ]
    creds = ServiceAccountCredentials.from_json_keyfile_dict(creds_dict, scope)
    return gspread.authorize(creds)


def fetch_sheets_leads(dt_from: date, dt_to: date) -> list[dict]:
    """Lê leads da aba Leads filtrando por Data no período."""
    client = _get_sheet_client()
    sheet = client.open_by_key(SHEET_ID)
    ws = sheet.worksheet(SHEET_TAB)

    headers = ws.row_values(1)
    all_vals = ws.get_all_values()

    leads = []
    for row in all_vals[1:]:
        d = {}
        for i, h in enumerate(headers):
            if i < len(row) and h:
                d[h] = row[i]
        leads.append(d)

    # Filtrar por data
    filtered = []
    for l in leads:
        data_str = l.get("Data", "")
        try:
            dt = datetime.strptime(data_str, "%d/%m/%Y").date()
            if dt_from <= dt <= dt_to:
                l["_date"] = dt
                filtered.append(l)
        except ValueError:
            continue

    return filtered


# ── Zoho ─────────────────────────────────────────────────────

def fetch_zoho_deals(zoho, dt_from: str, dt_to: str) -> list[dict]:
    """Busca TODOS os deals entre dt_from e dt_to (sem filtro de pipeline)."""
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
                              "Pipeline,Created_By,Funil,Tag",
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

    return list({d["id"]: d for d in todos}.values())


# ── Normalização ─────────────────────────────────────────────

def normalizar_telefone(tel: str) -> str | None:
    if not tel:
        return None
    if "wa.me" in tel:
        m = re.search(r"wa\.me/(\d+)", tel)
        if m:
            tel = m.group(1)
    nums = re.sub(r"[^\d]", "", tel)
    if nums.startswith("55") and 12 <= len(nums) <= 13:
        return nums
    if 10 <= len(nums) <= 11:
        return f"55{nums}"
    if 12 <= len(nums) <= 13:
        return nums
    return None


def normalizar_nome(nome: str) -> str:
    return re.sub(r"\s+", " ", nome.strip().lower())


def owner_name(d: dict) -> str:
    o = d.get("Owner")
    return o.get("name", "") if isinstance(o, dict) else ""


# ── Cruzamento ───────────────────────────────────────────────

def cruzar(sheets_leads: list[dict], zoho_deals: list[dict]):
    """Cruza por telefone normalizado. Retorna (match, only_sheets, only_zoho)."""

    # Indexar Zoho por telefone
    zoho_by_phone = {}
    zoho_by_name = {}
    for d in zoho_deals:
        tel = d.get("Telefone", "") or d.get("Phone", "") or ""
        phone = normalizar_telefone(tel)
        if phone:
            zoho_by_phone[phone] = d
        nome = normalizar_nome(d.get("Deal_Name", ""))
        if nome:
            zoho_by_name[nome] = d

    # Indexar Sheets por telefone
    sheets_by_phone = {}
    for l in sheets_leads:
        tel = l.get("Telefone", "")
        phone = normalizar_telefone(tel)
        if phone:
            sheets_by_phone[phone] = l

    matched = []
    only_sheets = []
    only_zoho = []

    # Sheets → Zoho
    matched_phones = set()
    for phone, l in sheets_by_phone.items():
        if phone in zoho_by_phone:
            matched.append({"sheets": l, "zoho": zoho_by_phone[phone]})
            matched_phones.add(phone)
        else:
            # Tentar variação ±9
            alt = None
            if len(phone) == 13 and phone[4] == "9":
                alt = phone[:4] + phone[5:]
            elif len(phone) == 12:
                alt = phone[:4] + "9" + phone[4:]

            if alt and alt in zoho_by_phone:
                matched.append({"sheets": l, "zoho": zoho_by_phone[alt]})
                matched_phones.add(alt)
            else:
                # Fallback: match por nome
                nome = normalizar_nome(l.get("Nome", ""))
                if nome and nome in zoho_by_name:
                    matched.append({"sheets": l, "zoho": zoho_by_name[nome]})
                    matched_phones.add(normalizar_telefone(
                        zoho_by_name[nome].get("Telefone", "") or zoho_by_name[nome].get("Phone", "")
                    ) or "")
                else:
                    only_sheets.append(l)

    # Zoho → Sheets (deals sem match)
    for phone, d in zoho_by_phone.items():
        if phone not in matched_phones:
            # Checar variação
            alt = None
            if len(phone) == 13 and phone[4] == "9":
                alt = phone[:4] + phone[5:]
            elif len(phone) == 12:
                alt = phone[:4] + "9" + phone[4:]
            if alt and alt in sheets_by_phone:
                continue  # já matched
            if phone not in sheets_by_phone and (not alt or alt not in sheets_by_phone):
                only_zoho.append(d)

    return matched, only_sheets, only_zoho


# ── Relatório ────────────────────────────────────────────────

def gerar_relatorio(
    sheets_leads: list[dict],
    zoho_deals: list[dict],
    matched: list[dict],
    only_sheets: list[dict],
    only_zoho: list[dict],
    dt_from: date,
    dt_to: date,
):
    periodo = (
        dt_from.strftime("%d/%m/%Y")
        if dt_from == dt_to
        else f"{dt_from.strftime('%d/%m')} a {dt_to.strftime('%d/%m/%Y')}"
    )

    print(f"\n{'='*70}")
    print(f"  DISCREPÂNCIA SHEETS × ZOHO — {periodo}")
    print(f"{'='*70}")
    print(f"  Google Sheets (Leads):    {len(sheets_leads)}")
    print(f"  Zoho CRM (Deals):         {len(zoho_deals)}")
    print(f"  Match (mesmo lead):        {len(matched)}")
    print(f"  SÓ na Planilha:           {len(only_sheets)}")
    print(f"  SÓ no Zoho:               {len(only_zoho)}")
    print(f"  Diferença:                 {len(sheets_leads) - len(zoho_deals)} "
          f"({'planilha > zoho' if len(sheets_leads) > len(zoho_deals) else 'zoho > planilha'})")

    # ── Só na Planilha ───────────────────────────────────────
    if only_sheets:
        print(f"\n  {'─'*65}")
        print(f"  SÓ NA PLANILHA — {len(only_sheets)} leads (ausentes no Zoho)")
        print(f"  {'─'*65}")

        by_sdr = defaultdict(list)
        for l in only_sheets:
            sdr = l.get("SDR", "") or "(vazio)"
            by_sdr[sdr].append(l)

        print(f"\n  Por SDR:")
        for sdr in sorted(by_sdr.keys(), key=lambda s: -len(by_sdr[s])):
            leads = by_sdr[sdr]
            print(f"    {sdr:<26} {len(leads)}")

        print(f"\n  Detalhes:")
        for sdr in sorted(by_sdr.keys(), key=lambda s: -len(by_sdr[s])):
            leads = by_sdr[sdr]
            print(f"\n    {sdr} ({len(leads)}):")
            for l in leads:
                nome = l.get("Nome", "?")
                tel = l.get("Telefone", "")
                data = l.get("Data", "")
                dup = l.get("Duplicidade", "")
                print(f"      {nome:<35} {data}  {tel}  {dup}")

    # ── Só no Zoho ───────────────────────────────────────────
    if only_zoho:
        print(f"\n  {'─'*65}")
        print(f"  SÓ NO ZOHO — {len(only_zoho)} deals (ausentes na planilha)")
        print(f"  {'─'*65}")

        by_pipe = defaultdict(list)
        for d in only_zoho:
            pipe = d.get("Pipeline", "")
            if isinstance(pipe, dict):
                pipe = pipe.get("name", "")
            by_pipe[pipe or "(vazio)"].append(d)

        print(f"\n  Por Pipeline:")
        for pipe in sorted(by_pipe.keys(), key=lambda p: -len(by_pipe[p])):
            print(f"    {pipe:<35} {len(by_pipe[pipe])}")

        print(f"\n  Detalhes:")
        for d in only_zoho:
            nome = d.get("Deal_Name", "?")
            sdr = owner_name(d)
            pipe = d.get("Pipeline", "")
            if isinstance(pipe, dict):
                pipe = pipe.get("name", "")
            tel = d.get("Telefone", "") or d.get("Phone", "")
            print(f"    {nome:<35} {sdr:<20} {pipe}  {tel}")

    # ── Por dia (se período) ─────────────────────────────────
    if dt_from != dt_to:
        by_day_s = defaultdict(int)
        by_day_z = defaultdict(int)
        for l in sheets_leads:
            by_day_s[l.get("_date")] += 1
        for d in zoho_deals:
            try:
                dt = datetime.fromisoformat(
                    d.get("Created_Time", "").replace("Z", "+00:00")
                ).astimezone(BRT).date()
                by_day_z[dt] += 1
            except:
                pass

        all_days = sorted(set(by_day_s.keys()) | set(by_day_z.keys()))
        print(f"\n  {'─'*65}")
        print(f"  POR DIA")
        print(f"  {'─'*65}")
        print(f"  {'Dia':<18} {'Sheets':>7} {'Zoho':>7} {'Diff':>7}")
        print(f"  {'-'*42}")
        for day in all_days:
            if not day:
                continue
            s = by_day_s.get(day, 0)
            z = by_day_z.get(day, 0)
            diff = s - z
            dow = DIAS_SEMANA[day.weekday()]
            sign = f"+{diff}" if diff > 0 else str(diff)
            print(f"  {day.strftime('%d/%m')} ({dow})        {s:>7} {z:>7} {sign:>7}")
        ts = sum(by_day_s.values())
        tz = sum(by_day_z.values())
        td = ts - tz
        sign = f"+{td}" if td > 0 else str(td)
        print(f"  {'-'*42}")
        print(f"  {'TOTAL':<18} {ts:>7} {tz:>7} {sign:>7}")

    print()


# ── Main ─────────────────────────────────────────────────────

def main():
    agora = datetime.now(BRT)

    if len(sys.argv) > 2:
        dt_from = date.fromisoformat(sys.argv[1])
        dt_to = date.fromisoformat(sys.argv[2])
    elif len(sys.argv) > 1:
        dt_from = dt_to = date.fromisoformat(sys.argv[1])
    else:
        dt_from = dt_to = agora.date()

    print(f"Período: {dt_from} a {dt_to}")
    print()

    # 1. Google Sheets
    print("1. Lendo planilha Google Sheets...")
    sheets_leads = fetch_sheets_leads(dt_from, dt_to)
    print(f"   {len(sheets_leads)} leads na planilha")

    # 2. Zoho CRM
    print("2. Buscando deals no Zoho CRM...")
    zoho = ZohoClient()
    zoho_deals = fetch_zoho_deals(zoho, dt_from.isoformat(), dt_to.isoformat())
    print(f"   {len(zoho_deals)} deals no Zoho")

    # 3. Cruzar
    print("3. Cruzando...")
    matched, only_sheets, only_zoho = cruzar(sheets_leads, zoho_deals, )

    # 4. Relatório
    gerar_relatorio(sheets_leads, zoho_deals, matched, only_sheets, only_zoho, dt_from, dt_to)


if __name__ == "__main__":
    main()
