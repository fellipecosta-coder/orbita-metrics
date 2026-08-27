"""Umbler Real-time Monitoring — cruza leads do Zoho com chats do Umbler.

Para cada lead do mes, verifica no Umbler:
- Se tem chat criado
- Se recebeu msg do bot/template (script)
- Se SDR mandou msg manual
- Se lead respondeu
- Tempo desde criacao ate primeira msg

Logica importada de: zoho_slack_alerts/api/umbler_monitor/
"""

import json
import os
import re
import logging
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs

import requests
import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

logger = logging.getLogger(__name__)

# ── Config ──────────────────────────────────────────────────────────────

UMBLER_TOKEN = os.environ.get("UMBLER_API_TOKEN", "")
UMBLER_ORG = os.environ.get("UMBLER_ORG_ID", "aTBZKmY9Efgw_lLY")
UMBLER_BASE = "https://app-utalk.umbler.com/api"

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEETS_SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]

_cache = {"data": None, "timestamp": 0, "ttl": 600}  # 10 min cache


# ── Phone normalization (from umbler_monitor/config.py) ─────────────────

def normalize_phone(raw: str) -> str:
    """Normaliza telefone para formato E.164 (+5511999999999)."""
    if not raw:
        return ""
    s = re.sub(r"[^\d]", "", str(raw))
    # Extrair de wa.me/ URLs
    m = re.search(r"wa\.me/(\d+)", str(raw))
    if m:
        s = m.group(1)
    if not s:
        return ""
    if len(s) == 13 and s.startswith("55"):
        return f"+{s}"
    if len(s) == 12 and s.startswith("55"):
        return f"+{s}"
    if len(s) == 11:
        return f"+55{s}"
    if len(s) == 10:
        return f"+55{s}"
    if len(s) >= 12:
        return f"+{s}"
    return ""


# ── Umbler API calls (from umbler_monitor/api.py) ──────────────────────

def _umbler_headers():
    return {"Authorization": f"Bearer {UMBLER_TOKEN}"}


def find_contact(phone: str) -> dict | None:
    """Busca contato no Umbler por telefone."""
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/contacts/phone/",
            headers=_umbler_headers(),
            params={"organizationId": UMBLER_ORG, "phoneNumber": phone},
            timeout=10,
        )
        if resp.status_code == 200 and resp.text.strip():
            return resp.json()
    except Exception:
        pass
    return None


def get_chats(contact_id: str) -> list:
    """Lista chats de um contato."""
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/contacts/{contact_id}/chats/",
            headers=_umbler_headers(),
            params={"organizationId": UMBLER_ORG},
            timeout=10,
        )
        if resp.status_code == 200 and resp.text.strip():
            data = resp.json()
            if isinstance(data, list):
                return data
            return data.get("items", data.get("data", []))
    except Exception:
        pass
    return []


def get_messages(chat_id: str, limit: int = 20) -> list:
    """Busca mensagens de um chat."""
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/chats/{chat_id}/relative-messages",
            headers=_umbler_headers(),
            params={"organizationId": UMBLER_ORG, "limit": limit},
            timeout=10,
        )
        if resp.status_code == 200 and resp.text.strip():
            data = resp.json()
            if isinstance(data, list):
                return data
            return data.get("messages", data.get("items", data.get("data", [])))
    except Exception:
        pass
    return []


def classify_message(msg: dict) -> str:
    """Classifica tipo de mensagem."""
    source = msg.get("source", "")
    bot = msg.get("botInstance")
    template = msg.get("templateId")

    if source == "Contact":
        return "resposta_lead"
    if bot or template or source == "Bot":
        return "msg_automatica"
    if source == "Member":
        return "msg_sdr"
    return f"outro_{source}"


# ── Sheets fetch ────────────────────────────────────────────────────────

def _fetch_leads(year: int, month: int) -> pd.DataFrame:
    raw = os.environ.get("GOOGLE_CREDENTIALS")
    if not raw:
        return pd.DataFrame()
    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(raw), SHEETS_SCOPES)
    client = gspread.authorize(creds)
    ss = client.open(SPREADSHEET_NAME)
    vals = ss.worksheet("Leads").get_all_values()
    if not vals:
        return pd.DataFrame()
    df = pd.DataFrame(vals[1:], columns=vals[0])
    df["Data"] = pd.to_datetime(df["Data"], dayfirst=True, errors="coerce")
    return df[(df["Data"].dt.month == month) & (df["Data"].dt.year == year)]


# ── Main monitoring logic ───────────────────────────────────────────────

def _monitor_leads(year: int, month: int, max_leads: int = 50):
    """Cruza leads do mes com Umbler. Retorna metricas de atendimento real."""

    now = _time.time()
    cache_key = f"{year}-{month}"
    if (_cache["data"] and _cache.get("key") == cache_key and
        (now - _cache["timestamp"]) < _cache["ttl"]):
        return _cache["data"]

    leads = _fetch_leads(year, month)
    if leads.empty:
        return {"available": False, "reason": "no_leads"}

    # Limitar para nao estourar rate limit
    sample = leads.head(max_leads)
    total = len(leads)

    results = []
    for _, lead in sample.iterrows():
        phone_raw = str(lead.get("Telefone", ""))
        phone = normalize_phone(phone_raw)
        name = str(lead.get("Nome", ""))
        sdr = str(lead.get("SDR", "")).strip()
        created = lead.get("Data")

        result = {
            "name": name,
            "sdr": sdr,
            "phone_ok": bool(phone),
            "has_chat": False,
            "bot_sent": False,
            "sdr_sent": False,
            "lead_replied": False,
            "first_msg_type": None,
            "msg_count": 0,
        }

        if not phone:
            results.append(result)
            continue

        # Buscar no Umbler
        contact = find_contact(phone)
        _time.sleep(0.15)

        if not contact:
            results.append(result)
            continue

        contact_id = contact.get("id", "")
        if not contact_id:
            results.append(result)
            continue

        chats = get_chats(contact_id)
        _time.sleep(0.15)

        if not chats:
            results.append(result)
            continue

        result["has_chat"] = True

        # Analisar mensagens do primeiro chat
        chat_id = chats[0].get("id", "")
        if chat_id:
            msgs = get_messages(chat_id, 30)
            _time.sleep(0.15)

            result["msg_count"] = len(msgs)
            for msg in msgs:
                tipo = classify_message(msg)
                if tipo == "msg_automatica":
                    result["bot_sent"] = True
                    if not result["first_msg_type"]:
                        result["first_msg_type"] = "bot"
                elif tipo == "msg_sdr":
                    result["sdr_sent"] = True
                    if not result["first_msg_type"]:
                        result["first_msg_type"] = "sdr"
                elif tipo == "resposta_lead":
                    result["lead_replied"] = True

        results.append(result)

    # Agregar metricas
    total_analyzed = len(results)
    has_phone = sum(1 for r in results if r["phone_ok"])
    has_chat = sum(1 for r in results if r["has_chat"])
    bot_sent = sum(1 for r in results if r["bot_sent"])
    sdr_sent = sum(1 for r in results if r["sdr_sent"])
    lead_replied = sum(1 for r in results if r["lead_replied"])
    no_contact = sum(1 for r in results if r["phone_ok"] and not r["has_chat"])

    # Por SDR
    by_sdr = {}
    for r in results:
        sdr = r["sdr"] or "(Sem SDR)"
        if sdr not in by_sdr:
            by_sdr[sdr] = {"leads": 0, "chat": 0, "bot": 0, "sdr_msg": 0, "reply": 0, "no_contact": 0}
        by_sdr[sdr]["leads"] += 1
        if r["has_chat"]:
            by_sdr[sdr]["chat"] += 1
        if r["bot_sent"]:
            by_sdr[sdr]["bot"] += 1
        if r["sdr_sent"]:
            by_sdr[sdr]["sdr_msg"] += 1
        if r["lead_replied"]:
            by_sdr[sdr]["reply"] += 1
        if r["phone_ok"] and not r["has_chat"]:
            by_sdr[sdr]["no_contact"] += 1

    by_sdr_list = [{"name": k, **v} for k, v in sorted(by_sdr.items(), key=lambda x: -x[1]["leads"])]

    # Leads sem contato (alerta)
    no_contact_leads = [r for r in results if r["phone_ok"] and not r["has_chat"]]

    data = {
        "available": True,
        "source": "umbler_realtime",
        "total_leads": total,
        "analyzed": total_analyzed,
        "funnel": [
            {"stage": "Leads (amostra)", "count": total_analyzed},
            {"stage": "Telefone valido", "count": has_phone},
            {"stage": "Chat criado", "count": has_chat},
            {"stage": "Bot enviou", "count": bot_sent},
            {"stage": "SDR enviou", "count": sdr_sent},
            {"stage": "Lead respondeu", "count": lead_replied},
        ],
        "no_contact": no_contact,
        "no_contact_leads": [{"name": r["name"], "sdr": r["sdr"]} for r in no_contact_leads[:20]],
        "by_sdr": by_sdr_list,
        "sample_size": max_leads,
    }

    _cache["data"] = data
    _cache["timestamp"] = now
    _cache["key"] = cache_key
    return data


# ── Handler ─────────────────────────────────────────────────────────────

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            year = int(qs.get("year", [datetime.now().year])[0])
            month = int(qs.get("month", [datetime.now().month])[0])
            max_leads = int(qs.get("limit", [50])[0])

            if not UMBLER_TOKEN:
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(json.dumps({"available": False, "reason": "umbler_token_missing"}).encode())
                return

            data = _monitor_leads(year, month, max_leads)

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, s-maxage=600, stale-while-revalidate=1200")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("umbler_realtime error")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(exc)}).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
