"""Sincroniza pautas do #qg-vendas → tabela pautas_comerciais.

Roda diário via GitHub Actions. Estratégia:

1. Pulla mensagens do #qg-vendas dos últimos 14 dias via Slack API
2. Filtra mensagens substantivas (≥150 chars OU mention @channel OU thread parent com replies)
3. Para cada uma:
   - Usa Claude haiku-4-5 pra resumir em 1-2 frases + extrair tags + métricas mencionadas
   - Calcula importância heurística (1-5):
     * +1 base
     * +1 se autor é da liderança (Vidigal, Rafael Tomé, Rafael Duarte, Bruno Menezes, Otávio)
     * +1 se tem @channel ou @subteam
     * +1 se length > 400
     * +1 se thread tem ≥3 replies
4. Upsert via thread_ts (deduplicação)

Dependencies:
    pip install requests anthropic psycopg2-binary python-dotenv

CLI:
    python scripts/jobs/sync_pautas_qg.py           # últimos 14d
    python scripts/jobs/sync_pautas_qg.py --days 30 # janela customizada
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    import psycopg2
    import requests
    from anthropic import Anthropic
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install requests anthropic psycopg2-binary python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))
QG_VENDAS_CHANNEL_ID = "C088MBQ551A"

LIDERANCA_NAMES = {
    "gustavo vidigal", "rafael tomé", "rafael duarte",
    "diego menezes costa", "otávio reis", "bruno",
}

MIN_LENGTH_TO_SUMMARIZE = 150
SLEEP_BETWEEN_HAIKU_CALLS = 0.3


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
        params = {"channel": QG_VENDAS_CHANNEL_ID, "oldest": oldest, "limit": 200}
        if cursor:
            params["cursor"] = cursor
        data = _slack_call("conversations.history", token, **params)
        msgs.extend(data.get("messages", []))
        cursor = data.get("response_metadata", {}).get("next_cursor")
        if not cursor:
            break
        time.sleep(1.2)
    return msgs


def resolve_user(uid: str, token: str, cache: dict[str, str]) -> str:
    if uid in cache:
        return cache[uid]
    try:
        data = _slack_call("users.info", token, user=uid)
        u = data["user"]
        cache[uid] = u.get("real_name") or u.get("name") or uid
    except Exception:
        cache[uid] = uid
    return cache[uid]


def is_substantial(m: dict) -> bool:
    text = m.get("text", "")
    if len(text) >= MIN_LENGTH_TO_SUMMARIZE:
        return True
    if "<!channel>" in text or "<!here>" in text:
        return True
    if "<!subteam^" in text:
        return True
    if m.get("reply_count", 0) >= 3:
        return True
    return False


def importance(m: dict, author_name: str) -> int:
    score = 1
    if author_name.lower() in LIDERANCA_NAMES:
        score += 1
    text = m.get("text", "")
    if "<!channel>" in text or "<!here>" in text or "<!subteam^" in text:
        score += 1
    if len(text) > 400:
        score += 1
    if m.get("reply_count", 0) >= 3:
        score += 1
    return min(score, 5)


SUMMARY_SYSTEM = """Você é um analista comercial da Órbita Educação. Receberá uma mensagem do canal Slack #qg-vendas e deve resumir em JSON.

Sua tarefa: extrair em PT-BR:
- resumo: 1-2 frases concisas do que está sendo discutido (máx 200 chars)
- tags: 3-7 tags curtas em lowercase, snake-case sem espaços (ex: ["no-show","sprint","fechamento"])
- metricas_mencionadas: nomes técnicos das métricas mencionadas (ex: ["receita_vendas_novas","taxa_no_show"]) — vazio se nenhuma
- pessoas_mencionadas: nomes de pessoas mencionadas (vazio se nenhuma)

Métricas válidas (use só estas se aparecerem): receita_total, receita_vendas_novas, receita_ascensoes, receita_renovacoes, taxa_no_show, taxa_conversao_agendamento_venda, ticket_medio_vendas_novas, pipeline_aberto, vendas_por_closer, agendamentos_por_sdr, meta_atingida_pct

Retorne APENAS JSON válido, sem markdown, sem prefixo."""


def summarize_with_haiku(text: str, anthropic_client: Anthropic) -> dict | None:
    try:
        resp = anthropic_client.messages.create(
            model="claude-haiku-4-5",
            max_tokens=400,
            system=SUMMARY_SYSTEM,
            messages=[{"role": "user", "content": f"Mensagem do canal:\n\n{text[:2000]}"}],
        )
        blocks = [b for b in resp.content if getattr(b, "type", None) == "text"]
        if not blocks:
            return None
        raw = blocks[0].text.strip()
        # Remove cercas de markdown se presentes
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception as e:
        log.warning("haiku summarize falhou: %s", str(e)[:120])
        return None


def upsert(conn, rows: list[dict]) -> tuple[int, int]:
    inserted, updated = 0, 0
    with conn.cursor() as cur:
        for r in rows:
            cur.execute("""
                INSERT INTO pautas_comerciais
                  (data, autor, canal, thread_ts, texto_resumo, texto_original,
                   pessoas_mencionadas, metricas_mencionadas, tags, importancia, link_slack)
                VALUES (%s, %s, 'qg-vendas', %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (thread_ts) WHERE thread_ts IS NOT NULL
                DO UPDATE SET
                  texto_resumo = EXCLUDED.texto_resumo,
                  tags = EXCLUDED.tags,
                  metricas_mencionadas = EXCLUDED.metricas_mencionadas,
                  importancia = EXCLUDED.importancia
                RETURNING (xmax = 0) AS is_insert
            """, (
                r["data"], r["autor"], r["thread_ts"], r["texto_resumo"], r["texto_original"],
                r["pessoas_mencionadas"], r["metricas_mencionadas"], r["tags"],
                r["importancia"], r["link_slack"],
            ))
            res = cur.fetchone()
            if res and res[0]:
                inserted += 1
            else:
                updated += 1
        conn.commit()
    return inserted, updated


def main():
    days = 14
    if "--days" in sys.argv:
        i = sys.argv.index("--days")
        days = int(sys.argv[i + 1])

    slack_token = os.environ.get("SLACK_READ_TOKEN")
    anthropic_key = os.environ.get("ANTHROPIC_API_KEY")
    dsn = os.environ.get("DATABASE_URL")
    if not slack_token:
        log.error("SLACK_READ_TOKEN ausente"); sys.exit(1)
    if not dsn:
        log.error("DATABASE_URL ausente"); sys.exit(1)
    if not anthropic_key:
        log.warning("ANTHROPIC_API_KEY ausente — sumarização vai pular, salvando texto bruto")

    oldest_dt = datetime.now(BRT) - timedelta(days=days)
    oldest = oldest_dt.timestamp()
    log.info("Pulling #qg-vendas desde %s…", oldest_dt.date().isoformat())
    raw_msgs = fetch_messages(slack_token, oldest)
    log.info("  → %d mensagens brutas", len(raw_msgs))

    substantial = [m for m in raw_msgs if is_substantial(m)]
    log.info("  → %d mensagens substantivas", len(substantial))

    anthropic_client = Anthropic(api_key=anthropic_key) if anthropic_key else None
    user_cache: dict[str, str] = {}

    rows = []
    for m in substantial:
        ts = float(m.get("ts", 0))
        if not ts:
            continue
        dt = datetime.fromtimestamp(ts, tz=BRT)

        uid = m.get("user") or ""
        author = m.get("username") or (m.get("bot_profile") or {}).get("name") or "unknown"
        if uid:
            author = resolve_user(uid, slack_token, user_cache)
        # Pula bots (Vendas Órbita, Ops BOT, Novos Leads — esses já têm canais próprios)
        if author.lower() in {"vendas orbita", "ops bot", "novos leads", "infra bot", "dados bot", "dash orbita - duarte"}:
            continue

        text = m.get("text", "")
        summary_data: dict | None = None
        if anthropic_client and len(text) > MIN_LENGTH_TO_SUMMARIZE:
            summary_data = summarize_with_haiku(text, anthropic_client)
            time.sleep(SLEEP_BETWEEN_HAIKU_CALLS)

        if summary_data:
            resumo = summary_data.get("resumo", text[:200])
            tags = summary_data.get("tags", [])
            metricas = summary_data.get("metricas_mencionadas", [])
            pessoas = summary_data.get("pessoas_mencionadas", [])
        else:
            resumo = text[:200].strip()
            tags = []
            metricas = []
            pessoas = []

        score = importance(m, author)

        rows.append({
            "data": dt.date().isoformat(),
            "autor": author,
            "thread_ts": str(ts),
            "texto_resumo": resumo[:1000],
            "texto_original": text[:5000],
            "pessoas_mencionadas": pessoas if pessoas else None,
            "metricas_mencionadas": metricas if metricas else None,
            "tags": tags if tags else None,
            "importancia": score,
            "link_slack": None,  # workspace URL custom — opcional
        })

    if not rows:
        log.info("Nada para inserir.")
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
