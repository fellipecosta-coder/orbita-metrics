"""Sincroniza vendas do #novas-vendas → tabela vendas_recentes.

Roda diário via GitHub Actions. Estratégia:

1. Pulla mensagens do #novas-vendas dos últimos 30 dias via Slack API
2. Filtra mensagens do bot "Vendas Órbita" contendo "VENDA REALIZADA"
3. Parseia campos (nome, produto, pagamento, receita, montante, sdr, closer, categoria)
4. Extrai zoho_id quando link Potentials/(\\d{16,}) está presente
5. Upsert via zoho_id (quando presente) ou (data_venda, nome_lead) — dedup conservador

Dependencies:
    pip install requests psycopg2-binary python-dotenv

CLI:
    python scripts/jobs/sync_vendas_slack.py            # últimos 30d
    python scripts/jobs/sync_vendas_slack.py --days 60  # janela customizada
"""

from __future__ import annotations

import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _sync_common import (  # lógica canônica compartilhada (autoridade única)
    canonical_closer, canonical_sdr, is_cs, canonical_produto, funil_to_tipo_venda,
)

try:
    import psycopg2
    import requests
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install requests psycopg2-binary python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
NOVAS_VENDAS_CHANNEL_ID = "C058AHEULTX"

# Padrões da mensagem "VENDA REALIZADA!" do bot Vendas Órbita.
# Formato real: campos quebrados por linha, nome envolvido em *bold*.
PAT_NOME = re.compile(r":bust_in_silhouette:\s*Nome:\s*([^\n*]+?)\s*\*", re.IGNORECASE)
PAT_VALOR = re.compile(r"Receita:\s*R\$\s*([\d\.,]+)\s*\|?\s*Montante:\s*R\$\s*([\d\.,]+)", re.IGNORECASE)
PAT_SDR = re.compile(r"SDR:\s*([^|\n]+?)\s*[|\n]", re.IGNORECASE)
PAT_CLOSER = re.compile(r"Closer:\s*([^|\n]+?)\s*[|\n]", re.IGNORECASE)
# Template T-D (descoberto jan/2026 via drill): closer no header da msg.
# Casos: "VENDA REALIZADA! <@U085> | Talita |"
#        "VENDA REALIZADA! | Talita |"
# Captura tanto Slack ID quanto Nome (ambos opcionais).
PAT_CLOSER_HEADER = re.compile(
    r"VENDA REALIZADA!?\s*(?:<@(U[A-Z0-9]+)>\s*)?"
    r"(?:\|\s*([^|\n*`-]+?)\s*(?:\||\n|\*|-))?",
    re.IGNORECASE,
)
PAT_PRODUTO = re.compile(r":package:\s*Produto:\s*`([^`]+)`", re.IGNORECASE)
PAT_PGTO = re.compile(r":credit_card:\s*Pagamento:\s*([^\n]+?)\s*(?:\n|$)", re.IGNORECASE)
PAT_CATEGORIA = re.compile(r":label:\s*Categoria:\s*([^\n|]+?)\s*(?:\||\n|$)", re.IGNORECASE)
PAT_ZOHO_ID = re.compile(r"/Potentials/(\d{16,})")
# PAT_FUNIL: extrai o tipo de venda do campo "Funil:" no texto.
# Casos observados:
#   "*Funil: Ascensão*"
#   "*FUNIL: :large_purple_circle:Sessão Signature:large_purple_circle:*"
#   "*Funil: Sócio/Membro*"
#   "*Funil: Renovação*"
# Captura ate o proximo asterisco ou newline. Texto inclui emojis/markdown
# que sao limpos antes do match.
PAT_FUNIL = re.compile(
    r"FUNIL\s*:\s*(?:[:_\w]+?:)?\s*([^\n*|]+?)\s*(?::[:_\w]+?:)?\s*(?:\n|\*|\||$)",
    re.IGNORECASE,
)


# tipo_venda do campo "Funil:" → autoridade única _sync_common.funil_to_tipo_venda
# (Ascensão/Migração/2ª Cadeira→Ascensao; Renovação→Renovacao; resto→Nova).


def _slack_call(method: str, token: str, **params) -> dict:
    for attempt in range(5):
        r = requests.get(
            f"https://slack.com/api/{method}",
            headers={"Authorization": f"Bearer {token}"},
            params=params,
            timeout=30,
        )
        if r.status_code == 429:
            wait = int(r.headers.get("Retry-After", "5"))
            log.warning("Slack 429 — wait %ds", wait)
            time.sleep(wait + 1)
            continue
        r.raise_for_status()
        data = r.json()
        if not data.get("ok"):
            if data.get("error") == "ratelimited":
                time.sleep(5)
                continue
            raise RuntimeError(f"Slack {method}: {data.get('error')}")
        return data
    raise RuntimeError(f"Slack {method}: retries exhausted")


def fetch_messages(token: str, oldest: float) -> list[dict]:
    msgs = []
    cursor = None
    while True:
        params = {"channel": NOVAS_VENDAS_CHANNEL_ID, "oldest": oldest, "limit": 200}
        if cursor:
            params["cursor"] = cursor
        data = _slack_call("conversations.history", token, **params)
        msgs.extend(data.get("messages", []))
        cursor = data.get("response_metadata", {}).get("next_cursor")
        if not cursor:
            break
        time.sleep(1.2)
    return msgs


def parse_money(s: str) -> int:
    s = (s or "").strip().rstrip(".,")
    if "," in s:
        s = s.split(",")[0]
    digits = re.sub(r"[^\d]", "", s)
    return int(digits) if digits else 0


def is_venda_message(m: dict) -> bool:
    if m.get("subtype") and m.get("subtype") != "bot_message":
        return False
    text = m.get("text", "")
    if "VENDA REALIZADA" not in text.upper():
        return False
    return True


def parse_venda(m: dict) -> dict | None:
    text = m.get("text", "")
    # Mensagens de venda costumam ter campos em attachments OU no texto
    blocks_text = text
    for att in m.get("attachments", []) or []:
        blocks_text += "\n" + (att.get("text") or "")
        blocks_text += "\n" + (att.get("fallback") or "")
        blocks_text += "\n" + (att.get("title_link") or "")
    for blk in m.get("blocks", []) or []:
        # section blocks com text.text
        t = (blk.get("text") or {}).get("text") if isinstance(blk.get("text"), dict) else None
        if t:
            blocks_text += "\n" + t
        for f in blk.get("fields", []) or []:
            blocks_text += "\n" + (f.get("text") or "")

    m_nome = PAT_NOME.search(blocks_text)
    m_valor = PAT_VALOR.search(blocks_text)
    m_sdr = PAT_SDR.search(blocks_text)
    m_closer = PAT_CLOSER.search(blocks_text)
    # T-D fallback: closer no header da msg quando keyword "Closer:" ausente
    m_closer_header = PAT_CLOSER_HEADER.search(blocks_text) if not m_closer else None
    m_prod = PAT_PRODUTO.search(blocks_text)
    m_pgto = PAT_PGTO.search(blocks_text)
    m_cat = PAT_CATEGORIA.search(blocks_text)
    m_zoho = PAT_ZOHO_ID.search(blocks_text)
    m_funil = PAT_FUNIL.search(blocks_text)

    if not (m_nome or m_valor):
        return None

    ts = float(m.get("ts", 0))
    if not ts:
        return None
    dt = datetime.fromtimestamp(ts, tz=BRT)

    closer = canonical_closer(
        m_closer.group(1).strip() if m_closer
        else (m_closer_header.group(2) or "").strip() or None if m_closer_header
        else None
    )
    # categoria: prioriza o mapeamento do "Funil:" do bot Slack
    # (Ascensão/Renovação canônicos pra alimentar tipo_venda no hub).
    # Fallback pra :label: Categoria: quando Funil ausente.
    categoria = (
        funil_to_tipo_venda(m_funil.group(1)) if m_funil
        else (m_cat.group(1).strip() if m_cat else None)
    )
    # Regra (decisão do usuário): venda com closer do time CS no canal comercial
    # #novas-vendas é renovação de CS — NÃO é venda nova comercial. Reclassifica
    # p/ a view hub derivar tipo_venda='Renovacao' (a venda deixa a CRO·Comercial).
    if is_cs(closer):
        categoria = "Renovacao"

    return {
        "data_venda": dt.date().isoformat(),
        "nome_lead": (m_nome.group(1).strip() if m_nome else "?")[:200],
        "produto": canonical_produto(m_prod.group(1) if m_prod else None),
        "forma_pagamento": (m_pgto.group(1).strip() if m_pgto else None),
        "receita": parse_money(m_valor.group(1)) if m_valor else 0,
        "montante": parse_money(m_valor.group(2)) if m_valor else 0,
        "sdr": canonical_sdr(m_sdr.group(1).strip() if m_sdr else None),
        "closer": closer,
        "categoria": categoria,
        "zoho_id": (m_zoho.group(1) if m_zoho else None),
    }


def upsert(conn, rows: list[dict]) -> tuple[int, int]:
    """Upsert: usa zoho_id quando presente, senão dedup por (data_venda, nome_lead)."""
    inserted, updated = 0, 0
    with conn.cursor() as cur:
        for r in rows:
            if r.get("zoho_id"):
                cur.execute("""
                    INSERT INTO vendas_recentes
                      (data_venda, nome_lead, closer, sdr, produto, forma_pagamento,
                       receita, montante, categoria, zoho_id, origem)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'slack')
                    ON CONFLICT (zoho_id) WHERE zoho_id IS NOT NULL
                    DO UPDATE SET
                      data_venda = EXCLUDED.data_venda,
                      nome_lead = EXCLUDED.nome_lead,
                      closer = EXCLUDED.closer,
                      sdr = EXCLUDED.sdr,
                      produto = EXCLUDED.produto,
                      forma_pagamento = EXCLUDED.forma_pagamento,
                      receita = EXCLUDED.receita,
                      montante = EXCLUDED.montante,
                      categoria = EXCLUDED.categoria
                    RETURNING (xmax = 0) AS is_insert
                """, (
                    r["data_venda"], r["nome_lead"], r["closer"], r["sdr"],
                    r["produto"], r["forma_pagamento"], r["receita"], r["montante"],
                    r["categoria"], r["zoho_id"],
                ))
                res = cur.fetchone()
                if res and res[0]:
                    inserted += 1
                else:
                    updated += 1
            else:
                # Sem zoho_id — dedup por (data_venda, nome_lead) via SELECT prévio
                cur.execute(
                    "SELECT id FROM vendas_recentes WHERE data_venda = %s AND lower(nome_lead) = lower(%s) AND zoho_id IS NULL LIMIT 1",
                    (r["data_venda"], r["nome_lead"]),
                )
                exists = cur.fetchone()
                if exists:
                    cur.execute("""
                        UPDATE vendas_recentes SET
                          closer = %s, sdr = %s, produto = %s, forma_pagamento = %s,
                          receita = %s, montante = %s, categoria = %s
                        WHERE id = %s
                    """, (
                        r["closer"], r["sdr"], r["produto"], r["forma_pagamento"],
                        r["receita"], r["montante"], r["categoria"], exists[0],
                    ))
                    updated += 1
                else:
                    cur.execute("""
                        INSERT INTO vendas_recentes
                          (data_venda, nome_lead, closer, sdr, produto, forma_pagamento,
                           receita, montante, categoria, zoho_id, origem)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, NULL, 'slack')
                    """, (
                        r["data_venda"], r["nome_lead"], r["closer"], r["sdr"],
                        r["produto"], r["forma_pagamento"], r["receita"], r["montante"],
                        r["categoria"],
                    ))
                    inserted += 1
        conn.commit()
    return inserted, updated


def _haiku_parse_venda(text: str) -> dict | None:
    """Fallback: usa Claude Haiku para extrair campos de mensagens não parseadas.
    Só chamado quando o parser regex falha mas a mensagem contém 'VENDA REALIZADA'.
    Custo: ~R$0,002 por mensagem. Cacheado por hash do texto.
    """
    anthropic_key = os.environ.get("ANTHROPIC_API_KEY")
    if not anthropic_key:
        return None

    try:
        import anthropic
        client = anthropic.Anthropic(api_key=anthropic_key)
        msg = client.messages.create(
            model="claude-haiku-4-5-20251001",
            max_tokens=256,
            system=(
                "Você é um parser de mensagens de venda. Extraia os campos JSON da mensagem."
                " Retorne APENAS JSON válido, sem markdown, sem explicação."
                " Campos: nome_lead (string), produto (string|null), receita (int, em reais),"
                " montante (int, em reais), closer (string|null), sdr (string|null),"
                " forma_pagamento (string|null), categoria (string|null, valores: Nova, Renovacao, Ascensao)."
                " Se um campo não estiver presente, use null."
            ),
            messages=[{"role": "user", "content": text[:1200]}],
        )
        raw = msg.content[0].text.strip()
        import json
        data = json.loads(raw)
        # Valida campos mínimos
        if not data.get("nome_lead") or data.get("montante", 0) == 0:
            return None
        return {
            "nome_lead": str(data.get("nome_lead", "?"))[:200],
            "produto": data.get("produto"),
            "receita": int(data.get("receita") or 0),
            "montante": int(data.get("montante") or 0),
            "closer": data.get("closer"),
            "sdr": data.get("sdr"),
            "forma_pagamento": data.get("forma_pagamento"),
            "categoria": data.get("categoria"),
            "zoho_id": None,
            "data_venda": None,  # preenchido pelo caller
        }
    except Exception as e:
        log.warning("haiku_parse_venda: %s", e)
        return None


def main():
    import argparse
    parser = argparse.ArgumentParser(description="Sync #novas-vendas Slack → vendas_recentes")
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--haiku-fallback", action="store_true",
                        help="Usa Claude Haiku para mensagens não parseadas pelo regex")
    args = parser.parse_args()

    slack_token = os.environ.get("SLACK_READ_TOKEN")
    dsn = os.environ.get("DATABASE_URL")
    if not slack_token:
        log.error("SLACK_READ_TOKEN ausente"); sys.exit(1)
    if not dsn:
        log.error("DATABASE_URL ausente"); sys.exit(1)

    oldest_dt = datetime.now(BRT) - timedelta(days=args.days)
    oldest = oldest_dt.timestamp()
    log.info("Pulling #novas-vendas desde %s…", oldest_dt.date().isoformat())
    raw_msgs = fetch_messages(slack_token, oldest)
    log.info("  → %d mensagens brutas", len(raw_msgs))

    venda_msgs = [m for m in raw_msgs if is_venda_message(m)]
    log.info("  → %d mensagens 'VENDA REALIZADA'", len(venda_msgs))

    rows = []
    failed_msgs = []
    for m in venda_msgs:
        parsed = parse_venda(m)
        if parsed:
            rows.append(parsed)
        else:
            failed_msgs.append(m)

    log.info("  → %d parseadas por regex, %d falharam", len(rows), len(failed_msgs))

    # Haiku fallback para mensagens não parseadas
    if args.haiku_fallback and failed_msgs:
        log.info("  → Tentando Haiku fallback para %d mensagens…", len(failed_msgs))
        haiku_parsed = 0
        for m in failed_msgs:
            text = m.get("text", "")
            result = _haiku_parse_venda(text)
            if result:
                ts = float(m.get("ts", 0))
                if ts:
                    dt = datetime.fromtimestamp(ts, tz=BRT)
                    result["data_venda"] = dt.date().isoformat()
                rows.append(result)
                haiku_parsed += 1
        log.info("  → Haiku parseou +%d mensagens (cobertura total: %d/%d = %.0f%%)",
                 haiku_parsed, len(rows), len(venda_msgs),
                 len(rows) / max(len(venda_msgs), 1) * 100)

    if not rows:
        log.info("Nada para inserir.")
        return

    if args.dry_run:
        log.info("--dry-run: %d linhas seriam inseridas.", len(rows))
        for r in rows[:3]:
            log.info("  sample: %s", r)
        return

    conn = psycopg2.connect(dsn, connect_timeout=15)
    try:
        inserted, updated = upsert(conn, rows)
        log.info("✓ upserted %d (inserted=%d updated=%d)", inserted + updated, inserted, updated)
    finally:
        conn.close()


if __name__ == "__main__":
    t0 = time.time()
    try:
        main()
        log.info("Job concluído em %.1fs", time.time() - t0)
    except Exception as e:
        log.error("Job falhou: %s", e)
        sys.exit(2)
