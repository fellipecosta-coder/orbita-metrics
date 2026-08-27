"""Daily Control — Relatorio diario em tempo real.

Cruza leads de hoje (Sheets) com Umbler (chats + mensagens).
Tambem verifica leads de dias anteriores que foram atendidos hoje.

Logica importada do script de controle diario.
"""

import json
import os
import re
import logging
import time as _time
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse, parse_qs
from collections import defaultdict

import requests
import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

# Resolução canônica de SDR — MESMA do hub (migration 018) e dos syncs
# (_sync_common). Substitui o SDR_ALIASES local (2 entradas).
try:
    from api.services.canonical_pessoa import canonical_sdr, FALLBACK_PESSOA
except ImportError:  # fallback p/ runtime onde 'api' não é pacote (CWD = api/)
    import os as _os
    import sys as _sys
    _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
    from services.canonical_pessoa import canonical_sdr, FALLBACK_PESSOA

logger = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
UMBLER_BASE = "https://app-utalk.umbler.com/api"
UMBLER_TOKEN = os.environ.get("UMBLER_API_TOKEN", "")
ORG_ID = os.environ.get("UMBLER_ORG_ID", "aTBZKmY9Efgw_lLY")

SPREADSHEET_ID = "1DemoOrbitaPlanilhaFicticiaExemplo000000000"
SCOPES = ["https://spreadsheets.google.com/feeds", "https://www.googleapis.com/auth/drive"]

_cache = {"data": None, "timestamp": 0, "ttl": 300}


def _normalize_phone(tel):
    if not tel:
        return None
    if "wa.me" in str(tel):
        m = re.search(r"wa\.me/(\d+)", str(tel))
        if m:
            tel = m.group(1)
    nums = re.sub(r"[^\d]", "", str(tel))
    if nums.startswith("55") and 12 <= len(nums) <= 13:
        return f"+{nums}"
    if 10 <= len(nums) <= 11:
        return f"+55{nums}"
    if 12 <= len(nums) <= 13:
        return f"+{nums}"
    return None


def _parse_brt(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(BRT)
    except Exception:
        return None


def _umb_headers():
    return {"Authorization": f"Bearer {UMBLER_TOKEN}"}


def _fetch_all_chats_april():
    """Busca todos os chats de abril do Umbler."""
    inicio = "2026-04-01T03:00:00+00:00"
    all_chats = []
    all_ids = set()
    for skip in range(0, 3000, 250):
        try:
            r = requests.get(
                f"{UMBLER_BASE}/v1/chats",
                params={"organizationId": ORG_ID, "limit": 250, "order": "desc", "skip": skip},
                headers=_umb_headers(), timeout=15,
            )
        except Exception:
            break
        if r.status_code != 200:
            break
        data = r.json()
        chats = data if isinstance(data, list) else data.get("items", data.get("data", []))
        if not chats:
            break
        new = 0
        oldest = None
        for ch in chats:
            cid = ch.get("id", "")
            if cid not in all_ids:
                all_ids.add(cid)
                all_chats.append(ch)
                new += 1
                oldest = ch.get("createdAtUTC", "")
        if new == 0:
            break
        if oldest and oldest < inicio:
            break
        _time.sleep(0.1)
    return all_chats


def _build_phone_index(chats):
    """Indexa chats por telefone (com variantes de DDD+9)."""
    idx = {}
    for ch in chats:
        contact = ch.get("contact", {}) or {}
        phone = contact.get("phoneNumber", "")
        if phone and phone not in idx:
            idx[phone] = ch
            pn = phone.replace("+", "")
            if len(pn) == 13 and pn[4] == "9":
                idx[f"+{pn[:4]}{pn[5:]}"] = ch
            elif len(pn) == 12:
                idx[f"+{pn[:4]}9{pn[4:]}"] = ch
    return idx


def _check_messages_today(chat_id, created_utc, hoje):
    """Verifica se houve contato SDR e resposta do lead nas msgs."""
    r = {"falou": False, "resp": False}
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/chats/{chat_id}/relative-messages",
            params={"organizationId": ORG_ID, "take": 30, "direction": "1", "fromEventUtc": created_utc},
            headers=_umb_headers(), timeout=10,
        )
        if resp.status_code == 200:
            data = resp.json()
            msgs = data.get("messages", []) if isinstance(data, dict) else data if isinstance(data, list) else []
            for m in msgs:
                if not isinstance(m, dict):
                    continue
                src = m.get("source", "")
                if src in ("External", "Member"):
                    r["falou"] = True
                if src == "Contact":
                    r["resp"] = True
    except Exception:
        pass
    _time.sleep(0.04)
    return r


def _check_attended_today(chat_id, agora_utc, hoje):
    """Verifica se lead de dia anterior foi atendido hoje."""
    try:
        resp = requests.get(
            f"{UMBLER_BASE}/v1/chats/{chat_id}/relative-messages",
            params={"organizationId": ORG_ID, "take": 10, "direction": "0", "fromEventUtc": agora_utc},
            headers=_umb_headers(), timeout=10,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        msgs = data.get("messages", []) if isinstance(data, dict) else data if isinstance(data, list) else []
    except Exception:
        return None
    _time.sleep(0.04)

    sdr_hoje = False
    resp_hoje = False
    for m in msgs:
        if not isinstance(m, dict):
            continue
        evt = _parse_brt(m.get("eventAtUTC"))
        if not evt or evt.date() != hoje:
            continue
        if m.get("source") in ("External", "Member"):
            sdr_hoje = True
        if m.get("source") == "Contact":
            resp_hoje = True

    if sdr_hoje:
        return {"resp_hoje": resp_hoje}
    return None


def _run_daily_control():
    """Executa o controle diario completo."""
    now = _time.time()
    if _cache["data"] and (now - _cache["timestamp"]) < _cache["ttl"]:
        return _cache["data"]

    agora = datetime.now(BRT)
    hoje = agora.date()
    hoje_utc = datetime(hoje.year, hoje.month, hoje.day, 3, 0, 0, tzinfo=timezone.utc).isoformat()

    # 1. Buscar leads da planilha
    raw = os.environ.get("GOOGLE_CREDENTIALS", "")
    if not raw:
        return {"available": False, "reason": "no_credentials"}

    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(raw), SCOPES)
    client = gspread.authorize(creds)
    ws = client.open_by_key(SPREADSHEET_ID).worksheet("Leads")
    headers = ws.row_values(1)
    all_vals = ws.get_all_values()

    leads_hoje = []
    leads_ant = []
    total_hoje_raw = 0

    for row in all_vals[1:]:
        d = {}
        for i, h in enumerate(headers):
            if i < len(row) and h:
                d[h] = row[i]
        try:
            dt = datetime.strptime(d.get("Data", ""), "%d/%m/%Y").date()
            if dt.month != hoje.month or dt.year != hoje.year:
                continue
            if dt == hoje:
                total_hoje_raw += 1
            if d.get("Score Lead", "").strip() == "Semi Desqualificado":
                continue
            d["_date"] = dt
            d["_phone"] = _normalize_phone(d.get("Telefone", ""))
            if dt == hoje:
                leads_hoje.append(d)
            else:
                leads_ant.append(d)
        except Exception:
            pass

    semi_hoje = total_hoje_raw - len(leads_hoje)

    if not UMBLER_TOKEN:
        result = {
            "available": True,
            "source": "sheets_only",
            "hoje": hoje.strftime("%d/%m/%Y"),
            "hora": agora.strftime("%H:%M"),
            "leads_hoje_total": total_hoje_raw,
            "leads_hoje_validos": len(leads_hoje),
            "semi_desq": semi_hoje,
            "leads_anteriores": len(leads_ant),
            "umbler_available": False,
        }
        _cache["data"] = result
        _cache["timestamp"] = now
        return result

    # 2. Buscar chats do Umbler
    all_chats = _fetch_all_chats_april()
    chat_by_phone = _build_phone_index(all_chats)
    chats_hoje = sum(1 for ch in all_chats if ch.get("createdAtUTC", "") >= hoje_utc)

    # 3. Analisar leads de hoje
    res_hoje = []
    for l in leads_hoje:
        phone = l["_phone"]
        r = {"chat": False, "falou": False, "resp": False}
        if phone and phone in chat_by_phone:
            ch = chat_by_phone[phone]
            r["chat"] = True
            cid = ch.get("id")
            cc = ch.get("createdAtUTC")
            if cid and cc:
                check = _check_messages_today(cid, cc, hoje)
                r.update(check)
        res_hoje.append({**l, **r})

    # 4. Verificar leads anteriores atendidos hoje
    atend_ant = []
    agora_utc = agora.astimezone(timezone.utc).isoformat()
    checked = 0
    for l in leads_ant:
        phone = l["_phone"]
        if not phone:
            continue
        ch = chat_by_phone.get(phone)
        if not ch:
            continue
        cid = ch.get("id")
        if not cid:
            continue
        result_att = _check_attended_today(cid, agora_utc, hoje)
        if result_att:
            atend_ant.append({**l, **result_att})
        checked += 1
        if checked >= 500:
            break

    # 5. Agregar por SDR — deriva o conjunto de SDRs canônicos presentes nos dados
    # (antes era hardcoded em 3 nomes, perdendo Bianca/Fernanda etc.).
    sdr_names = sorted(
        {canonical_sdr(r.get("SDR", "")) for r in (res_hoje + atend_ant)} - {FALLBACK_PESSOA}
    )
    sdrs_data = {}
    for sdr_name in sdr_names:
        sh = [r for r in res_hoje if canonical_sdr(r.get("SDR", "")) == sdr_name]
        sa = [a for a in atend_ant if canonical_sdr(a.get("SDR", "")) == sdr_name]
        n = len(sh)
        fl = sum(1 for r in sh if r["falou"])
        rp = sum(1 for r in sh if r["resp"])
        sem = [r for r in sh if not r["chat"]]
        rp_ant = sum(1 for a in sa if a.get("resp_hoje"))

        # Score breakdown
        scores = {}
        for score in ["Muito Qualificado", "Qualificado", "Neutro"]:
            sc = [r for r in sh if r.get("Score Lead", "").strip() == score]
            if sc:
                scores[score] = {
                    "total": len(sc),
                    "contato": sum(1 for r in sc if r["falou"]),
                    "resp": sum(1 for r in sc if r["resp"]),
                }

        sdrs_data[sdr_name] = {
            "leads_hoje": n,
            "contato_sdr": fl,
            "responderam": rp,
            "sem_contato": len(sem),
            "sem_contato_nomes": [r.get("Nome", "?") for r in sem],
            "atendidos_anterior": len(sa),
            "resp_anterior": rp_ant,
            "total_atendimentos": fl + len(sa),
            "total_respostas": rp + rp_ant,
            "scores": scores,
        }

    # Consolidado
    t_h = len(leads_hoje)
    t_fl = sum(1 for r in res_hoje if r["falou"])
    t_rp = sum(1 for r in res_hoje if r["resp"])
    t_ant = len(atend_ant)
    t_rpa = sum(1 for a in atend_ant if a.get("resp_hoje"))

    result = {
        "available": True,
        "source": "umbler_realtime",
        "hoje": hoje.strftime("%d/%m/%Y"),
        "hora": agora.strftime("%H:%M"),
        "leads_hoje_total": total_hoje_raw,
        "leads_hoje_validos": t_h,
        "semi_desq": semi_hoje,
        "leads_anteriores": len(leads_ant),
        "chats_abril": len(all_chats),
        "chats_hoje": chats_hoje,
        "umbler_available": True,
        "consolidado": {
            "contato_sdr": t_fl,
            "pct_contato": round(t_fl / t_h * 100) if t_h > 0 else 0,
            "responderam": t_rp,
            "pct_resp": round(t_rp / t_h * 100) if t_h > 0 else 0,
            "sem_contato": t_h - t_fl,
            "atendidos_anterior": t_ant,
            "resp_anterior": t_rpa,
            "total_atendimentos": t_fl + t_ant,
            "total_respostas": t_rp + t_rpa,
        },
        "by_sdr": sdrs_data,
    }

    _cache["data"] = result
    _cache["timestamp"] = now
    return result


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            data = _run_daily_control()

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

        except Exception as exc:
            logger.exception("daily_control error")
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
