"""Relatório: alcance das mensagens automáticas (bot) do Umbler Talk.

Cruza todos os deals do Pipeline Comercial com contatos no Umbler Talk
e reporta quais leads foram alcançados pelo bot (possuem chat criado).

Uso:
    python relatorio_bot_umbler.py
"""

import os
import re
import time
import json
from collections import Counter, defaultdict
from datetime import datetime

from dotenv import load_dotenv
load_dotenv()
load_dotenv('../.env')

import requests
from services.deals_service import DealsService
from infrastructure.zoho_client import ZohoClient


UMBLER_BASE = "https://app-utalk.umbler.com/api"
UMBLER_TOKEN = os.environ.get("UMBLER_API_TOKEN", "")
ORG_ID = "aTBZKmY9Efgw_lLY"


def umbler_headers():
    return {"Authorization": f"Bearer {UMBLER_TOKEN}"}


def normalizar_telefone(tel: str) -> str | None:
    if not tel:
        return None
    nums = re.sub(r"[^\d]", "", tel)
    if nums.startswith("55") and 12 <= len(nums) <= 13:
        return f"+{nums}"
    if 10 <= len(nums) <= 11:
        return f"+55{nums}"
    if 12 <= len(nums) <= 13:
        return f"+{nums}"
    return None


def buscar_contato_umbler(phone: str) -> dict | None:
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/contacts/phone/",
            params={"organizationId": ORG_ID, "phoneNumber": phone},
            headers=umbler_headers(),
            timeout=15,
        )
        if resp.status_code == 200:
            return resp.json()
        return None
    except Exception:
        return None


def buscar_chats_contato(contact_id: str) -> list:
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/contacts/{contact_id}/chats/",
            params={"organizationId": ORG_ID},
            headers=umbler_headers(),
            timeout=15,
        )
        if resp.status_code == 200:
            data = resp.json()
            return data if isinstance(data, list) else data.get("items", data.get("data", []))
        return []
    except Exception:
        return []


def buscar_deals_pipeline_comercial():
    """Busca todos os deals do Pipeline Comercial (2026+)."""
    svc = DealsService()
    todos = []
    pagina = 1
    while True:
        try:
            lote = svc.search_deals(
                criteria='((Pipeline:equals:Pipeline - Comercial) and (Created_Time:greater_equal:2026-01-01T00:00:00+00:00))',
                page=pagina, per_page=200,
            )
        except Exception as e:
            err = str(e)
            if 'NO_CONTENT' in err or 'LIMIT_REACHED' in err:
                break
            if 'Connection' in err or 'timeout' in err.lower() or 'Max retries' in err:
                time.sleep(5)
                continue
            break
        if not lote:
            break
        todos.extend(lote)
        if len(lote) < 200:
            break
        pagina += 1
        time.sleep(1)

    return list({d['id']: d for d in todos}.values())


def main():
    print("\n" + "=" * 70)
    print("  RELATÓRIO — ALCANCE DO BOT UMBLER TALK")
    print("=" * 70)

    print("\n1. Buscando deals do Pipeline Comercial (2026+)...")
    deals = buscar_deals_pipeline_comercial()
    print(f"   Total de deals: {len(deals)}")

    # Excluir Social Selling e Palestra paTI
    filtrados = []
    for d in deals:
        tags = d.get('Tag', [])
        if isinstance(tags, list):
            tag_names = [t.get('name', '') if isinstance(t, dict) else str(t) for t in tags]
        else:
            tag_names = [str(tags)] if tags else []
        if any('social selling' in t.lower() for t in tag_names):
            continue
        funil = d.get('Funil', '') or ''
        if isinstance(funil, dict):
            funil = funil.get('name', '') or funil.get('display_value', '') or ''
        if 'palestrapati' in funil.lower().replace(' ', ''):
            continue
        if any('palestrapati' in t.lower().replace(' ', '') for t in tag_names):
            continue
        filtrados.append(d)

    print(f"   Após filtros (sem Social Selling / PalestraPaTI): {len(filtrados)}")

    print("\n2. Cruzando com Umbler Talk...\n")

    com_chat = []
    sem_chat = []
    sem_telefone = []

    for i, d in enumerate(filtrados):
        telefone_raw = d.get('Telefone', '') or d.get('Phone', '') or ''
        if 'wa.me' in telefone_raw:
            match = re.search(r'wa\.me/(\d+)', telefone_raw)
            if match:
                telefone_raw = match.group(1)

        phone = normalizar_telefone(telefone_raw)
        if not phone:
            sem_telefone.append(d)
            continue

        contato = buscar_contato_umbler(phone)
        if contato:
            contact_id = contato.get("id")
            chats = buscar_chats_contato(contact_id)
            d["_umbler_phone"] = phone
            d["_umbler_chats"] = len(chats) if isinstance(chats, list) else 0
            d["_umbler_chat_data"] = chats

            # Analisar última mensagem de cada chat
            d["_tem_resposta_lead"] = False
            d["_tem_msg_member"] = False
            for chat in (chats if isinstance(chats, list) else []):
                if isinstance(chat, dict):
                    last_msg = chat.get("lastMessage", {})
                    if isinstance(last_msg, dict):
                        source = last_msg.get("source", "")
                        if source == "Contact":
                            d["_tem_resposta_lead"] = True
                        elif source == "Member":
                            d["_tem_msg_member"] = True

            if chats:
                com_chat.append(d)
            else:
                sem_chat.append(d)
        else:
            sem_chat.append(d)

        if (i + 1) % 30 == 0:
            print(f"   ... {i + 1}/{len(filtrados)} verificados | Com chat: {len(com_chat)}")
        time.sleep(0.15)

    print(f"   ... {len(filtrados)}/{len(filtrados)} verificados\n")

    # ---- Métricas ----
    total = len(filtrados)
    total_com_chat = len(com_chat)
    total_sem_chat = len(sem_chat)
    total_sem_tel = len(sem_telefone)

    # Leads com resposta (lastMessage.source == Contact)
    com_resposta = [d for d in com_chat if d.get("_tem_resposta_lead")]
    # Leads com msg da SDR (lastMessage.source == Member)
    com_msg_sdr = [d for d in com_chat if d.get("_tem_msg_member")]

    print("=" * 70)
    print("  RESULTADO — ALCANCE DO BOT")
    print("=" * 70)
    print(f"\n  Total de leads (Pipeline Comercial 2026):  {total}")
    print(f"  Sem telefone válido:                       {total_sem_tel}")
    print(f"  Com telefone válido:                       {total - total_sem_tel}")
    print()
    print(f"  Receberam msg do bot (têm chat):           {total_com_chat}  ({_pct(total_com_chat, total)})")
    print(f"  NÃO receberam (sem chat no Umbler):        {total_sem_chat}  ({_pct(total_sem_chat, total)})")
    print()
    print(f"  Lead respondeu (última msg = Contact):     {len(com_resposta)}  ({_pct(len(com_resposta), total_com_chat)} dos alcançados)")
    print(f"  SDR interagiu (última msg = Member):       {len(com_msg_sdr)}  ({_pct(len(com_msg_sdr), total_com_chat)} dos alcançados)")

    # ---- Por estágio ----
    print(f"\n  --- POR ESTÁGIO (leads com chat no Umbler) ---")
    stage_counter = Counter()
    stage_resposta = Counter()
    for d in com_chat:
        s = d.get("Stage", "?")
        stage_counter[s] += 1
        if d.get("_tem_resposta_lead"):
            stage_resposta[s] += 1

    print(f"  {'Estágio':<30} {'Com Chat':>10} {'Respondeu':>12}")
    print(f"  {'-' * 55}")
    for s, n in stage_counter.most_common():
        resp = stage_resposta.get(s, 0)
        print(f"  {s:<30} {n:>10} {resp:>12}")

    # ---- Por owner ----
    print(f"\n  --- POR OWNER (leads com chat no Umbler) ---")
    owner_counter = Counter()
    owner_resposta = Counter()
    for d in com_chat:
        o = d.get("Owner")
        owner = o.get("name", "") if isinstance(o, dict) else ""
        owner_counter[owner] += 1
        if d.get("_tem_resposta_lead"):
            owner_resposta[owner] += 1

    print(f"  {'Owner':<25} {'Com Chat':>10} {'Respondeu':>12} {'Taxa':>8}")
    print(f"  {'-' * 58}")
    for o, n in owner_counter.most_common():
        resp = owner_resposta.get(o, 0)
        taxa = f"{resp/n*100:.0f}%" if n > 0 else "0%"
        print(f"  {o:<25} {n:>10} {resp:>12} {taxa:>8}")

    # ---- Por mês de criação ----
    print(f"\n  --- POR MÊS DE CRIAÇÃO ---")
    mes_total = Counter()
    mes_com_chat = Counter()
    mes_resposta = Counter()

    for d in filtrados:
        created = d.get("Created_Time", "")
        mes = created[:7] if created else "?"
        mes_total[mes] += 1

    for d in com_chat:
        created = d.get("Created_Time", "")
        mes = created[:7] if created else "?"
        mes_com_chat[mes] += 1
        if d.get("_tem_resposta_lead"):
            mes_resposta[mes] += 1

    print(f"  {'Mês':<12} {'Total':>8} {'Bot alcançou':>14} {'Respondeu':>12} {'Taxa Resp.':>12}")
    print(f"  {'-' * 62}")
    for mes in sorted(mes_total.keys()):
        t = mes_total[mes]
        c = mes_com_chat.get(mes, 0)
        r = mes_resposta.get(mes, 0)
        taxa = f"{r/c*100:.0f}%" if c > 0 else "-"
        print(f"  {mes:<12} {t:>8} {c:>14} {r:>12} {taxa:>12}")

    print()


def _pct(part, total):
    if total == 0:
        return "0%"
    return f"{part/total*100:.1f}%"


if __name__ == "__main__":
    main()
