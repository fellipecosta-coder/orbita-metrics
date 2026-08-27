"""Webhooks consolidados no FastAPI (cal / tldv / umbler).

Antes eram 3 Serverless Functions Vercel separadas (api/cal_webhook.py,
api/tldv_webhook.py, api/umbler_webhook.py). Consolidados aqui p/ caber no
limite de 12 funções do plano Hobby (eram 8 funções Python → 5).

URLs públicas PRESERVADAS via rewrite no vercel.json:
    /api/cal_webhook    → /api/v2  (esta função)
    /api/tldv_webhook   → /api/v2
    /api/umbler_webhook → /api/v2
As rotas abaixo são registradas no path ORIGINAL (sem prefixo /api/v2), que é
o que o FastAPI enxerga (o rewrite só decide QUAL função atende).

Trabalho síncrono (Slack/Sheets/DB) roda em threadpool p/ não travar o event loop.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool

router = APIRouter()


# ─────────────────────────── Cal.com ───────────────────────────
@router.post("/api/cal_webhook")
async def cal_webhook(request: Request):
    from api.services.cal_service import process_webhook
    from api.services.slack_service import SlackSendError
    try:
        payload = await request.json()
    except Exception:
        return Response("Invalid JSON.", status_code=400)
    try:
        result = await run_in_threadpool(process_webhook, payload)
        return Response(f"Processed: {result}", status_code=200)
    except ValueError as exc:
        return Response(str(exc), status_code=400)
    except SlackSendError as exc:
        return Response(f"Slack error: {exc}", status_code=500)
    except Exception as exc:  # noqa: BLE001
        return Response(f"Error: {exc}", status_code=500)


@router.get("/api/cal_webhook")
async def cal_webhook_health():
    return Response("Cal.com webhook endpoint is active.", status_code=200)


# ─────────────────────────── TL;DV ───────────────────────────
@router.post("/api/tldv_webhook")
async def tldv_webhook(request: Request):
    from api.services.tldv_service import process_webhook
    from api.services.slack_service import SlackSendError
    from api.infrastructure.tldv_client import TldvApiError
    try:
        payload = await request.json()
    except Exception:
        return Response("Invalid JSON.", status_code=400)
    try:
        result = await run_in_threadpool(process_webhook, payload)
        return Response(f"Processed: {result}", status_code=200)
    except ValueError as exc:
        return Response(str(exc), status_code=400)
    except SlackSendError as exc:
        return Response(f"Slack error: {exc}", status_code=500)
    except TldvApiError as exc:
        return Response(f"TL;DV error: {exc}", status_code=500)
    except Exception as exc:  # noqa: BLE001
        return Response(f"Error: {exc}", status_code=500)


@router.get("/api/tldv_webhook")
async def tldv_webhook_health():
    return Response("TL;DV webhook endpoint is active.", status_code=200)


# ─────────────────────────── Umbler Talk ───────────────────────────
# Lógica portada de api/umbler_webhook.py (grava 'Dashboard SDR' no Sheets).
_BRT = timedelta(hours=-3)
_SHEET_NAME = "Dashboard SDR"


def _umbler_get_sheet():
    try:
        import gspread
        from oauth2client.service_account import ServiceAccountCredentials
    except ImportError:
        return None
    creds_json = os.environ.get("GOOGLE_CREDENTIALS")
    spreadsheet_id = os.environ.get("GOOGLE_SPREADSHEET_ID", "")
    if not creds_json or not spreadsheet_id:
        return None
    creds_dict = json.loads(creds_json)
    scope = [
        "https://spreadsheets.google.com/feeds",
        "https://www.googleapis.com/auth/drive",
    ]
    creds = ServiceAccountCredentials.from_json_keyfile_dict(creds_dict, scope)
    client = gspread.authorize(creds)
    spreadsheet = client.open_by_key(spreadsheet_id)
    try:
        return spreadsheet.worksheet(_SHEET_NAME)
    except gspread.exceptions.WorksheetNotFound:
        ws = spreadsheet.add_worksheet(title=_SHEET_NAME, rows=1000, cols=10)
        ws.append_row([
            "Timestamp", "Telefone", "Nome", "Tipo",
            "Canal", "Remetente", "Conteudo", "ChatID",
        ])
        return ws


def _umbler_classify(data: dict) -> dict | None:
    msg = data.get("Message") or data.get("message") or data
    if not msg:
        return None
    source = msg.get("source", "")
    content = msg.get("content", "") or ""
    bot_instance = msg.get("botInstance")
    template_id = msg.get("templateId")
    chat = msg.get("chat", {}) or {}
    contact = chat.get("contact", {}) or data.get("Contact", {}) or {}
    channel = chat.get("channel", {}) or data.get("Channel", {}) or {}
    member = msg.get("sentByOrganizationMember", {}) or {}
    phone = contact.get("phoneNumber", "")
    name = contact.get("name", "")
    channel_name = channel.get("name", "")
    chat_id = chat.get("id", "")
    if source == "Contact":
        tipo = "resposta_lead"
    elif bot_instance or template_id:
        tipo = "msg_automatica"
    elif source == "Member":
        tipo = "msg_sdr"
    elif source == "Bot":
        tipo = "msg_automatica"
    else:
        tipo = f"outro_{source}"
    remetente = ""
    if source == "Contact":
        remetente = name or phone
    elif source == "Member":
        remetente = member.get("name", member.get("id", "SDR"))
    elif source == "Bot":
        remetente = "Bot"
    now = datetime.now(timezone(_BRT)).strftime("%Y-%m-%d %H:%M:%S")
    return {
        "timestamp": now, "telefone": phone, "nome": name, "tipo": tipo,
        "canal": channel_name, "remetente": remetente,
        "conteudo": content[:200], "chat_id": chat_id,
    }


def _umbler_persist(data: dict) -> str:
    classified = _umbler_classify(data)
    if not classified:
        return "ignored"
    sheet = _umbler_get_sheet()
    if sheet:
        sheet.append_row([
            classified["timestamp"], classified["telefone"], classified["nome"],
            classified["tipo"], classified["canal"], classified["remetente"],
            classified["conteudo"], classified["chat_id"],
        ])
    return "ok"


@router.post("/api/umbler_webhook")
async def umbler_webhook(request: Request):
    try:
        body = await request.body()
        data = json.loads(body) if body else {}
        result = await run_in_threadpool(_umbler_persist, data)
        return Response(json.dumps({"status": result}), status_code=200,
                        media_type="application/json")
    except Exception as exc:  # noqa: BLE001 — webhook nunca deve 5xx (Umbler re-tenta)
        print(f"[Umbler] Erro: {exc}")
        return Response(json.dumps({"status": "error logged"}), status_code=200,
                        media_type="application/json")


@router.get("/api/umbler_webhook")
async def umbler_webhook_health():
    return Response(json.dumps({"status": "Umbler webhook endpoint ativo."}),
                    status_code=200, media_type="application/json")
