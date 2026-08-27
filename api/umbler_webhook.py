"""
Webhook receiver para eventos de mensagem do Umbler Talk.

Recebe eventos 'Message' e armazena métricas para o dashboard:
- Mensagens automáticas (bot/template)
- Mensagens da SDR (member)
- Respostas do lead (contact)

Os dados são salvos numa aba 'Dashboard SDR' no Google Sheets.
"""

import json
import os
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler

try:
    import gspread
    from oauth2client.service_account import ServiceAccountCredentials
except ImportError:
    gspread = None

SPREADSHEET_ID = os.environ.get("GOOGLE_SPREADSHEET_ID", "")
SHEET_NAME = "Dashboard SDR"
BRT = timedelta(hours=-3)


def _get_sheet():
    creds_json = os.environ.get("GOOGLE_CREDENTIALS")
    if not creds_json or not gspread:
        return None
    creds_dict = json.loads(creds_json)
    scope = [
        "https://spreadsheets.google.com/feeds",
        "https://www.googleapis.com/auth/drive",
    ]
    creds = ServiceAccountCredentials.from_json_keyfile_dict(creds_dict, scope)
    client = gspread.authorize(creds)
    spreadsheet = client.open_by_key(SPREADSHEET_ID)
    try:
        return spreadsheet.worksheet(SHEET_NAME)
    except gspread.exceptions.WorksheetNotFound:
        ws = spreadsheet.add_worksheet(title=SHEET_NAME, rows=1000, cols=10)
        ws.append_row([
            "Timestamp", "Telefone", "Nome", "Tipo",
            "Canal", "Remetente", "Conteudo", "ChatID",
        ])
        return ws


def _classify_message(data: dict) -> dict | None:
    """Classifica o evento de mensagem do Umbler."""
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

    # Classificar tipo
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

    now = datetime.now(timezone(BRT)).strftime("%Y-%m-%d %H:%M:%S")

    return {
        "timestamp": now,
        "telefone": phone,
        "nome": name,
        "tipo": tipo,
        "canal": channel_name,
        "remetente": remetente,
        "conteudo": content[:200],
        "chat_id": chat_id,
    }


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            data = json.loads(body) if body else {}

            classified = _classify_message(data)
            if not classified:
                self._respond(200, "ignored")
                return

            # Salvar no Google Sheets
            sheet = _get_sheet()
            if sheet:
                sheet.append_row([
                    classified["timestamp"],
                    classified["telefone"],
                    classified["nome"],
                    classified["tipo"],
                    classified["canal"],
                    classified["remetente"],
                    classified["conteudo"],
                    classified["chat_id"],
                ])

            print(f"[Umbler] {classified['tipo']} | {classified['nome']} | {classified['canal']}")
            self._respond(200, "ok")

        except Exception as e:
            print(f"[Umbler] Erro: {e}")
            self._respond(200, "error logged")

    def do_GET(self):
        self._respond(200, "Umbler webhook endpoint ativo.")

    def _respond(self, code: int, msg: str):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"status": msg}).encode())
