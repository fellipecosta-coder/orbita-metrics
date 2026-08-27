"""Sincroniza vendas CS dos canais Slack → cs_renovacoes_ascensoes.

Cobre dois canais com formato CS (Trilha/Guardiã, não Lead/Closer):
  - #renovações       (C089HQNMNTA) — bot '📣 GuardiãAlerta', 'RENOVAÇÃO REGISTRADA!'
  - #novas-vendas-atm (C0AME4EGFEK) — bot sem nome, 'NOVA VENDA AUR REGISTRADA!'

Mapeamento → cs_renovacoes_ascensoes:
  | canal              | tipo_venda | e_renovacao | e_ascensao | source        |
  | #renovações        | Renovação  | true        | false      | slack-renov   |
  | #novas-vendas-atm  | Nova venda | false       | false      | slack-atm     |

Dedup: id = f"slack:{ts}". Note: #renovações é redundante com
sync_renewals_hub.py (Hub Trilha). Use os campos `source` pra filtrar.

Dependencies:
    pip install requests psycopg2-binary python-dotenv

ENV: SLACK_READ_TOKEN, DATABASE_URL

CLI:
    python scripts/jobs/sync_vendas_cs_slack.py            # últimos 90d
    python scripts/jobs/sync_vendas_cs_slack.py --days 730 # janela ampla
    python scripts/jobs/sync_vendas_cs_slack.py --dry-run
    python scripts/jobs/sync_vendas_cs_slack.py --channels renovacoes,atm
"""

from __future__ import annotations

import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

try:
    import psycopg2
    from psycopg2.extras import execute_values
    import requests
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install requests psycopg2-binary python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _sync_common import canonical_produto  # autoridade canônica de produto (única)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

BRT = timezone(timedelta(hours=-3))

MES_PT = {
    1: "Jan", 2: "Fev", 3: "Mar", 4: "Abr", 5: "Mai", 6: "Jun",
    7: "Jul", 8: "Ago", 9: "Set", 10: "Out", 11: "Nov", 12: "Dez",
}

CHANNELS = {
    "renovacoes": {
        "id": "C089HQNMNTA",
        "markers": ["RENOVAÇÃO REGISTRADA"],
        "tipo_venda": "Renovação",
        "e_renovacao": True,
        "e_ascensao": False,
        "source": "slack-renov",
    },
    "atm": {
        "id": "C0AME4EGFEK",
        # 3 templates do BOT CS no #novas-vendas-atm:
        #  - "NOVA VENDA AUR REGISTRADA!"  (PDA→Aurora; Trilha + Receita|Montante)
        #  - "UPGRADE PARA PRO REGISTRADO!" (Starter/Anual→PDA Pro; idem)
        #  - "VENDA REALIZADA!"            (2ª cadeira; usa Nome: + valor na linha de pgto)
        "markers": ["NOVA VENDA AUR REGISTRADA", "UPGRADE PARA PRO REGISTRADO", "VENDA REALIZADA"],
        "tipo_venda": "Nova venda",
        "e_renovacao": False,
        "e_ascensao": False,
        "source": "slack-atm",
    },
}

PAT_TRILHA = re.compile(r":bust_in_silhouette:\s*Trilha:\s*\*([^*]+)\*", re.IGNORECASE)
# Template "VENDA REALIZADA!" (2ª cadeira) usa "Nome:" em vez de "Trilha:"
PAT_NOME = re.compile(r":bust_in_silhouette:\s*Nome:\s*\*([^*]+)\*", re.IGNORECASE)
PAT_PRODUTO = re.compile(r":package:\s*Produto:\s*([^\n]+?)\s*(?:\n|$)", re.IGNORECASE)
PAT_PAGAMENTO = re.compile(r":credit_card:\s*Pagamento:\s*([^\n]+?)\s*(?:\n|$)", re.IGNORECASE)
PAT_VALORES = re.compile(r"Receita:\s*R\$\s*([\d\.,]+)\s*\|?\s*Montante:\s*R\$\s*([\d\.,]+)", re.IGNORECASE)
# Valor embutido na linha de pagamento (ex.: "Pagamento: PIX - R$ 12.500,00") — 2ª cadeira
PAT_PGTO_VALOR = re.compile(r"Pagamento:[^\n]*?R\$\s*([\d\.,]+)", re.IGNORECASE)
PAT_2A_CADEIRA = re.compile(r"2[ªaº]\s*cadeira", re.IGNORECASE)
PAT_CICLO = re.compile(r":repeat:\s*Ciclo:\s*(\d+)", re.IGNORECASE)
PAT_HUB_LINK = re.compile(r"hub-cs\.vercel\.app/trilha/([a-f0-9-]{36})", re.IGNORECASE)
# Mentions toleram a forma renderizada <@UID|Nome> além da crua <@UID>
PAT_GUARDIA_USER = re.compile(r":dart:\s*Guardiã:\s*<@([A-Z0-9]+)(?:\|[^>]*)?>", re.IGNORECASE)
# Guardiã/vendedora no header do template "VENDA REALIZADA! <@UID>"
PAT_HEADER_USER = re.compile(r"VENDA REALIZADA!?\*?\s*<@([A-Z0-9]+)(?:\|[^>]*)?>", re.IGNORECASE)

PRODUTOS_VALIDOS = {"Aurora", "PDA Pro", "PDA Starter", "Mentoria Anual", "Mentoria Semestral", "Semestral antecipada"}


def normalize_produto(v: str | None) -> str | None:
    """Produto canônico via autoridade única (_sync_common.canonical_produto).
    'Semestral antecipada' → 'Mentoria Semestral' (antecipação é forma de pgto, não
    produto); 'PDA Pro → Aurora' → 'Aurora' (alvo). None → row pulada."""
    return canonical_produto(v)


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
                time.sleep(5); continue
            raise RuntimeError(f"Slack {method}: {data.get('error')}")
        return data
    raise RuntimeError(f"Slack {method}: retries exhausted")


def fetch_messages(token: str, channel_id: str, oldest: float) -> list[dict]:
    msgs: list[dict] = []
    cursor = None
    while True:
        params = {"channel": channel_id, "oldest": oldest, "limit": 200}
        if cursor:
            params["cursor"] = cursor
        data = _slack_call("conversations.history", token, **params)
        msgs.extend(data.get("messages", []))
        cursor = data.get("response_metadata", {}).get("next_cursor")
        if not cursor:
            break
        time.sleep(1.2)
    return msgs


def parse_money(s: str) -> float:
    s = (s or "").strip().rstrip(".,")
    if not s:
        return 0.0
    # BR: 1.234,56 ou 1234.56 — preferir vírgula como decimal
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


_user_name_cache: dict[str, str | None] = {}


def resolve_user_name(token: str, user_id: str) -> str | None:
    if user_id in _user_name_cache:
        return _user_name_cache[user_id]
    try:
        data = _slack_call("users.info", token, user=user_id)
    except RuntimeError:
        _user_name_cache[user_id] = None
        return None
    u = data.get("user", {})
    name = u.get("real_name") or u.get("profile", {}).get("display_name") or u.get("name")
    _user_name_cache[user_id] = name
    return name


def parse_message(m: dict, channel_conf: dict, token: str) -> dict | None:
    text = m.get("text", "") or ""
    blocks_text = text
    for blk in m.get("blocks", []) or []:
        t = (blk.get("text") or {}).get("text") if isinstance(blk.get("text"), dict) else None
        if t:
            blocks_text += "\n" + t

    if not any(mk.upper() in blocks_text.upper() for mk in channel_conf["markers"]):
        return None

    # nome: "Trilha:" (renov/AUR) ou "Nome:" (template 2ª cadeira)
    m_name = PAT_TRILHA.search(blocks_text) or PAT_NOME.search(blocks_text)
    if not m_name:
        return None
    nome_aluno = m_name.group(1).strip()
    if not nome_aluno:
        return None

    ts_raw = m.get("ts")
    if not ts_raw:
        return None
    dt = datetime.fromtimestamp(float(ts_raw), tz=BRT)

    m_prod = PAT_PRODUTO.search(blocks_text)
    produto_raw = m_prod.group(1).strip() if m_prod else None
    produto_norm = normalize_produto(produto_raw)
    if not produto_norm:
        log.warning("  skip ts=%s: produto %r não normalizável", ts_raw, produto_raw)
        return None

    # Classificação AUR: upgrade ('X → Y') OU 2ª cadeira ⇒ Ascensão (e_ascensao).
    # '2ª cadeira' segue a convenção de f_tipo_venda_canonico (%cadeira% → Ascensao).
    # DECISÃO a confirmar com o time de produto.
    is_ascensao = bool(produto_raw and (
        "→" in produto_raw or "->" in produto_raw or PAT_2A_CADEIRA.search(produto_raw)))
    tipo_venda = channel_conf["tipo_venda"]
    e_ascensao = channel_conf["e_ascensao"]
    e_renovacao = channel_conf["e_renovacao"]
    if is_ascensao and channel_conf["source"] == "slack-atm":
        tipo_venda = "Ascensão"
        e_ascensao = True

    # valor: "Receita | Montante"; senão, o R$ embutido na linha de pagamento (2ª cadeira)
    m_val = PAT_VALORES.search(blocks_text)
    if m_val:
        receita = parse_money(m_val.group(1))
        montante = parse_money(m_val.group(2))
    else:
        m_pv = PAT_PGTO_VALOR.search(blocks_text)
        montante = parse_money(m_pv.group(1)) if m_pv else None
        receita = montante
    # sanity de fonte: descarta placeholder (R$ 0,01) e corrige inversão Receita > Montante
    if (montante or 0) <= 0.01 and (receita or 0) <= 0.01:
        log.warning("  skip ts=%s: valor placeholder/zero", ts_raw)
        return None
    if receita and montante and receita > montante:
        montante = max(receita, montante)
    if not montante:
        log.warning("  skip ts=%s: sem valor", ts_raw)
        return None

    # guardiã: linha ":dart: Guardiã:" OU header "VENDA REALIZADA! <@UID>"
    m_guard = PAT_GUARDIA_USER.search(blocks_text) or PAT_HEADER_USER.search(blocks_text)
    guardia = resolve_user_name(token, m_guard.group(1)) if m_guard else None

    return {
        "id": f"slack:{ts_raw}",
        "source_id": ts_raw,
        "guardia": guardia,
        "vendedora": None,
        "nome_aluno": nome_aluno[:200],
        "data_fechamento": dt.date().isoformat(),
        "tipo_oportunidade": None,
        "tipo_venda": tipo_venda,
        "produto": produto_norm,
        "montante": montante,
        "assinatura": "Assinado",  # bot só posta após confirmação
        "mes_referencia": MES_PT.get(dt.month),
        "ano_referencia": dt.year,
        "e_ascensao": e_ascensao,
        "e_renovacao": e_renovacao,
        "e_assinatura": True,
        "source": channel_conf["source"],
    }


def upsert_rows(conn, rows: list[dict], dry: bool) -> int:
    if not rows or dry:
        return len(rows)
    values = [
        (
            r["id"], r["source_id"], r["guardia"], r["vendedora"], r["nome_aluno"],
            r["data_fechamento"], r["tipo_oportunidade"], r["tipo_venda"], r["produto"],
            r["montante"], r["assinatura"], r["mes_referencia"], r["ano_referencia"],
            r["e_ascensao"], r["e_renovacao"], r["e_assinatura"], r["source"],
        ) for r in rows
    ]
    with conn.cursor() as cur:
        execute_values(cur, """
            INSERT INTO cs_renovacoes_ascensoes
              (id, source_id, guardia, vendedora, nome_aluno, data_fechamento,
               tipo_oportunidade, tipo_venda, produto, montante, assinatura,
               mes_referencia, ano_referencia, e_ascensao, e_renovacao,
               e_assinatura, source)
            VALUES %s
            ON CONFLICT (id) DO UPDATE SET
              guardia = COALESCE(EXCLUDED.guardia, cs_renovacoes_ascensoes.guardia),
              nome_aluno = EXCLUDED.nome_aluno,
              data_fechamento = EXCLUDED.data_fechamento,
              tipo_venda = EXCLUDED.tipo_venda,
              produto = EXCLUDED.produto,
              montante = EXCLUDED.montante,
              assinatura = EXCLUDED.assinatura,
              mes_referencia = EXCLUDED.mes_referencia,
              ano_referencia = EXCLUDED.ano_referencia,
              updated_at = NOW()
        """, values, page_size=100)
        conn.commit()
    return len(rows)


def main():
    days = 90
    dry = False
    channels = list(CHANNELS.keys())
    if "--days" in sys.argv:
        days = int(sys.argv[sys.argv.index("--days") + 1])
    if "--dry-run" in sys.argv:
        dry = True
    if "--channels" in sys.argv:
        sel = sys.argv[sys.argv.index("--channels") + 1].split(",")
        channels = [c.strip() for c in sel if c.strip() in CHANNELS]

    token = os.environ.get("SLACK_READ_TOKEN")
    dsn = os.environ.get("DATABASE_URL")
    if not token: log.error("SLACK_READ_TOKEN ausente"); sys.exit(1)
    if not dsn: log.error("DATABASE_URL ausente"); sys.exit(1)

    oldest_dt = datetime.now(BRT) - timedelta(days=days)
    oldest = oldest_dt.timestamp()

    all_rows: list[dict] = []
    by_channel: dict[str, int] = {}
    for ch_key in channels:
        conf = CHANNELS[ch_key]
        log.info("Pulling #%s (%s) desde %s…", ch_key, conf["id"], oldest_dt.date().isoformat())
        msgs = fetch_messages(token, conf["id"], oldest)
        parsed = []
        for m in msgs:
            row = parse_message(m, conf, token)
            if row:
                parsed.append(row)
        log.info("  → %d msgs brutas, %d parseadas", len(msgs), len(parsed))
        by_channel[ch_key] = len(parsed)
        all_rows.extend(parsed)

    if not all_rows:
        log.info("Nada para upserted.")
        return

    conn = psycopg2.connect(dsn, connect_timeout=15)
    try:
        n = upsert_rows(conn, all_rows, dry)
        log.info("✓ upserted %d (dry=%s)", n, dry)
        for ch_key, count in by_channel.items():
            total_m = sum((r["montante"] or 0) for r in all_rows if r["source"] == CHANNELS[ch_key]["source"])
            log.info("  %-15s %d ops | R$ %s", ch_key, count, f"{total_m:,.0f}")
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
