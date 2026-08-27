"""Fonte: Slack `#novas-vendas` — parser oficial das mensagens do bot "Vendas Órbita".

Este canal é a **fonte primária** de quantidade de vendas novas (não inclui
renovações/ascensões — essas vivem em Hub Trilha). Em validação contra
13 meses de histórico (jun/2025 → jun/2026, 887 vendas), o parser cobre:
  - nome:               74% (variação "Nome:" vs "Trilha(o):")
  - produto:            51% (campo só presente em mensagens recentes)
  - montante > 0:       96%
  - receita > 0:        92%
  - zoho_deal_id:       91% (chave de dedup com Hub.vendas.zoho_id)
  - closer_slack_id:    35% (estável quando presente)
  - closer_nome:        >= 90% (fallback texto sem Slack ID — desde 2026-06)
  - sdr_slack_id:       29%
  - sdr_nome:           >= 80% (fallback texto sem Slack ID — desde 2026-06)

Closer / SDR templates suportados:
  T-A (estrito):  `Closer: Fulano | <@U01ABC>`       — Slack ID presente
  T-B (relaxado): `Closer: Fulano`                    — sem Slack ID
  T-C (markdown): `Closer: Fulano*` (bold via *)      — captura nome ate markup

Templates observados no canal `C058AHEULTX`:

  T1 (fev/2026)  — "Trilha(o):" + valor SEM "R$"
      :bust_in_silhouette: *Trilha(o): Mariana Prates*
      ├ :package: Produto:  `AURORA` :earth_asia: - *Ascensão*
      ├ :credit_card: Pagamento: PIX + Boleto
      └ :money_with_wings: Receita: R$10.000,00 | Montante: R$108.000

  T2 (fev–mar/2026) — "Nome:" + valor SEM "R$"
      *:bust_in_silhouette: Nome: Karoline Massari*
      └ :money_with_wings: Receita: 15.000,00 | Montante: 15.000,00

  T3 (abr/2026+) — "Nome:" + valor COM "R$" sem espaço
      *:bust_in_silhouette: Nome: Tais Bertan*
      └ :money_with_wings: Receita: R$6.000,00| Montante: R$36.000,00

Todos os templates incluem URL do Zoho `…/Potentials/{deal_id}` — chave de
ouro para reconciliar com `Hub.vendas.zoho_id`.

Uso:
    >>> from api._lib.receita.sources.slack import fetch_vendas, parse_message
    >>> from datetime import datetime, timezone
    >>> vendas = fetch_vendas(
    ...     oldest=datetime(2026,5,1,tzinfo=timezone.utc),
    ...     latest=datetime(2026,6,1,tzinfo=timezone.utc),
    ... )
    >>> total = sum(v.montante for v in vendas)
"""
from __future__ import annotations

import os
import re
import time
import asyncio
import logging
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from typing import Optional, List

import requests
import httpx

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constantes
# ---------------------------------------------------------------------------

CANAL_NOVAS_VENDAS = "C058AHEULTX"  # #novas-vendas
SLACK_API_HISTORY = "https://slack.com/api/conversations.history"

# Variações de bots/usuários autorizados a postar venda. Mensagens fora dessa
# lista mas com "VENDA REALIZADA" no texto também são aceitas (defensivo).
BOT_PUBLISHERS = {"Vendas Órbita", "Vendas Órbita APP", "Vendas Órbita Bot"}

# ---------------------------------------------------------------------------
# Regex — compilados uma vez, tolerantes às 3 variações de template
# ---------------------------------------------------------------------------

RE_NOME = re.compile(
    r"(?:Trilha\(o\)|Nome):\s*([^\n*]+?)(?:\s*\*|\n|$)",
    re.MULTILINE,
)
RE_PRODUTO = re.compile(r"Produto:\s*`([^`]+)`")
# Aceita "R$10.000,00", "10.000,00", "1.800", "10000" — opcionalmente com R$ e espaços
RE_RECEITA = re.compile(r"Receita:\s*R?\$?\s*([\d\.\,]+)", re.IGNORECASE)
RE_MONTANTE = re.compile(r"Montante:\s*R?\$?\s*([\d\.\,]+)", re.IGNORECASE)
RE_PAGAMENTO = re.compile(r"Pagamento:\s*([^\n*]+?)(?:\n|$)", re.MULTILINE)
# Closer / SDR: 3 templates observados no #novas-vendas
#   T-A (estrito):  `Closer: Fulano | <@U01ABC>`  ← Slack ID + nome explicito
#   T-B (relaxado): `Closer: Fulano`              ← sem Slack ID (fallback)
#   T-D (header):   `VENDA REALIZADA! <@U01ABC> | Talita |`
#                   `VENDA REALIZADA! | Talita |`
#                   ← closer no CABECALHO da msg, sem keyword "Closer:"
#                   (template descoberto em jan/2026 via drill missing_closers)
RE_CLOSER_FULL = re.compile(
    r"Closer:\s*([^\n|]*?)\s*\|\s*<@(U[A-Z0-9]+)>",
    re.IGNORECASE,
)
RE_CLOSER_NAME_ONLY = re.compile(
    # Captura "Closer: Nome" ate fim de linha ou caractere de markdown (* ` |).
    r"Closer:\s*([^\n*`|]+?)\s*(?:\n|$|\*|\||`)",
    re.IGNORECASE,
)
# T-D Header: VENDA REALIZADA! seguido de <@SlackID> opcional, depois | Nome |
# Captura ambos quando presentes. Casos:
#   "VENDA REALIZADA! <@U05C884B2DD> | Talita |"  → id=U085, nome=Talita
#   "VENDA REALIZADA! | Talita | -----"            → id=None, nome=Talita
#   "VENDA REALIZADA! <@U05C884B2DD>"               → id=U085, nome=None
RE_CLOSER_HEADER = re.compile(
    r"VENDA REALIZADA!?\s*(?:<@(U[A-Z0-9]+)>\s*)?"
    r"(?:\|\s*([^|\n*`-]+?)\s*(?:\||\n|\*|-))?",
    re.IGNORECASE,
)
RE_SDR_FULL = re.compile(
    r"SDR:\s*([^\n|]*?)\s*\|\s*<@(U[A-Z0-9]+)>",
    re.IGNORECASE,
)
RE_SDR_NAME_ONLY = re.compile(
    r"SDR:\s*([^\n*`|]+?)\s*(?:\n|$|\*|\||`)",
    re.IGNORECASE,
)

# Manter alias pra compat retroativa.
RE_CLOSER = RE_CLOSER_FULL
RE_SDR = RE_SDR_FULL
RE_ZOHO_ID = re.compile(r"Potentials/(\d{15,20})")
RE_TEMPO_CONV = re.compile(r"Tempo de convers[ãa]o:\s*(\d+)\s*dias", re.IGNORECASE)
RE_EVENTO = re.compile(r"Evento:\s*([^\n*`]+)")


# ---------------------------------------------------------------------------
# Tipos
# ---------------------------------------------------------------------------

@dataclass
class VendaSlack:
    """Uma venda extraída de uma mensagem do `#novas-vendas`."""

    # Identificação
    slack_ts: str           # timestamp Slack (chave única da mensagem)
    data: str               # YYYY-MM-DD em UTC
    mes: str                # YYYY-MM em UTC
    timestamp_unix: float   # ts numérico

    # Conteúdo parseado
    nome: Optional[str]
    produto: Optional[str]
    receita: float          # entrada / parcela inicial (R$)
    montante: float         # valor total do contrato (R$)
    pagamento: Optional[str]
    closer_nome: Optional[str]
    closer_slack_id: Optional[str]
    sdr_nome: Optional[str]
    sdr_slack_id: Optional[str]
    zoho_deal_id: Optional[str]   # chave de dedup com Hub.vendas.zoho_id
    evento: Optional[str]
    tempo_conversao_dias: Optional[int]

    # Diagnóstico
    parser_warnings: List[str]    # campos não-encontrados

    def to_dict(self) -> dict:
        return asdict(self)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _parse_money(s: Optional[str]) -> float:
    """Converte strings BR em float: "R$ 10.000,00" → 10000.0, "1.800" → 1800.0."""
    if not s:
        return 0.0
    s = re.sub(r"[R$\s]", "", str(s))
    if not s:
        return 0.0
    if "," in s and "." in s:
        # 10.000,00 → 10000.00
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        # 10000,00 → 10000.00
        s = s.replace(",", ".")
    elif s.count(".") == 1 and len(s.split(".")[-1]) == 3:
        # 1.800 (milhar, sem decimal) → 1800
        s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return 0.0


# ---------------------------------------------------------------------------
# Parser
# ---------------------------------------------------------------------------

def parse_message(text: str, slack_ts: str) -> Optional[VendaSlack]:
    """Extrai uma venda de um texto bruto. Retorna None se não for venda."""
    if not text or "VENDA REALIZADA" not in text:
        return None

    warnings: List[str] = []

    m_nome = RE_NOME.search(text)
    m_prod = RE_PRODUTO.search(text)
    m_rec = RE_RECEITA.search(text)
    m_mon = RE_MONTANTE.search(text)
    m_pag = RE_PAGAMENTO.search(text)
    # Closer: 3 estratégias com fallback em cascata.
    # T-A: `Closer: Fulano | <@SlackID>` (estrito — captura ambos)
    # T-B: `Closer: Fulano`               (relaxado — só nome)
    # T-D: `VENDA REALIZADA! <@SlackID> | Fulano |` (header novo — jan/2026+)
    m_clo_full = RE_CLOSER_FULL.search(text)
    m_clo_name = RE_CLOSER_NAME_ONLY.search(text) if not m_clo_full else None
    m_clo_header = (
        RE_CLOSER_HEADER.search(text)
        if not m_clo_full and not m_clo_name
        else None
    )
    m_sdr_full = RE_SDR_FULL.search(text)
    m_sdr_name = RE_SDR_NAME_ONLY.search(text) if not m_sdr_full else None
    m_zho = RE_ZOHO_ID.search(text)
    m_tc = RE_TEMPO_CONV.search(text)
    m_evt = RE_EVENTO.search(text)

    if not m_nome:
        warnings.append("nome_ausente")
    if not m_mon:
        warnings.append("montante_ausente")
    if not m_zho:
        warnings.append("zoho_deal_id_ausente")  # fallback necessário pra dedup

    receita = _parse_money(m_rec.group(1)) if m_rec else 0.0
    montante = _parse_money(m_mon.group(1)) if m_mon else 0.0

    ts_num = float(slack_ts) if slack_ts else 0.0
    dt = datetime.fromtimestamp(ts_num, tz=timezone.utc)

    return VendaSlack(
        slack_ts=slack_ts,
        timestamp_unix=ts_num,
        data=dt.strftime("%Y-%m-%d"),
        mes=dt.strftime("%Y-%m"),
        nome=m_nome.group(1).strip() if m_nome else None,
        produto=m_prod.group(1).strip() if m_prod else None,
        receita=receita,
        montante=montante,
        pagamento=m_pag.group(1).strip() if m_pag else None,
        closer_nome=(
            m_clo_full.group(1).strip() if m_clo_full
            else m_clo_name.group(1).strip() if m_clo_name
            else (m_clo_header.group(2) or "").strip() or None if m_clo_header
            else None
        ),
        closer_slack_id=(
            m_clo_full.group(2) if m_clo_full
            else m_clo_header.group(1) if m_clo_header and m_clo_header.group(1)
            else None
        ),
        sdr_nome=(
            m_sdr_full.group(1).strip() if m_sdr_full
            else m_sdr_name.group(1).strip() if m_sdr_name
            else None
        ),
        sdr_slack_id=m_sdr_full.group(2) if m_sdr_full else None,
        zoho_deal_id=m_zho.group(1) if m_zho else None,
        evento=m_evt.group(1).strip() if m_evt else None,
        tempo_conversao_dias=int(m_tc.group(1)) if m_tc else None,
        parser_warnings=warnings,
    )


# ---------------------------------------------------------------------------
# Fetch
# ---------------------------------------------------------------------------

class SlackFetchError(RuntimeError):
    """Erro de comunicação com a API do Slack."""


def fetch_vendas(
    oldest: datetime,
    latest: datetime,
    *,
    channel: str = CANAL_NOVAS_VENDAS,
    token: Optional[str] = None,
    timeout: int = 30,
    page_sleep: float = 0.3,
) -> List[VendaSlack]:
    """Lê histórico do canal entre `oldest` e `latest` e retorna vendas parseadas.

    Args:
        oldest: início da janela (timezone-aware).
        latest: fim da janela (timezone-aware).
        channel: ID do canal Slack. Default = `#novas-vendas`.
        token: bot token (escopo `channels:history`). Lê `SLACK_READ_TOKEN`
               do ambiente se não fornecido.
        timeout: timeout HTTP em segundos.
        page_sleep: pausa entre páginas para respeitar rate-limit.

    Returns:
        Lista de `VendaSlack` ordenada por timestamp ascendente.

    Raises:
        SlackFetchError: token ausente ou API rejeitou a request.
    """
    token = token or os.environ.get("SLACK_READ_TOKEN")
    if not token:
        raise SlackFetchError("SLACK_READ_TOKEN não está no ambiente")

    if oldest.tzinfo is None or latest.tzinfo is None:
        raise ValueError("oldest e latest devem ser timezone-aware (use timezone.utc)")

    headers = {"Authorization": f"Bearer {token}"}
    out: List[VendaSlack] = []
    cursor: Optional[str] = None

    while True:
        params = {
            "channel": channel,
            "oldest": oldest.timestamp(),
            "latest": latest.timestamp(),
            "limit": 200,
        }
        if cursor:
            params["cursor"] = cursor

        resp = requests.get(SLACK_API_HISTORY, headers=headers, params=params, timeout=timeout)
        data = resp.json()

        if not data.get("ok"):
            raise SlackFetchError(f"Slack API erro: {data.get('error')}")

        for m in data.get("messages", []):
            venda = parse_message(m.get("text") or "", m.get("ts", ""))
            if venda is not None:
                out.append(venda)

        cursor = data.get("response_metadata", {}).get("next_cursor")
        if not cursor:
            break
        time.sleep(page_sleep)

    out.sort(key=lambda v: v.timestamp_unix)
    return out


# ---------------------------------------------------------------------------
# Async variant — pra rodar dentro de FastAPI sem bloquear o event loop
# ---------------------------------------------------------------------------

async def fetch_vendas_async(
    oldest: datetime,
    latest: datetime,
    *,
    channel: str = CANAL_NOVAS_VENDAS,
    token: Optional[str] = None,
    timeout: float = 30.0,
    page_sleep: float = 0.3,
) -> List[VendaSlack]:
    """Versão async de `fetch_vendas` usando httpx."""
    token = token or os.environ.get("SLACK_READ_TOKEN")
    if not token:
        raise SlackFetchError("SLACK_READ_TOKEN não está no ambiente")

    if oldest.tzinfo is None or latest.tzinfo is None:
        raise ValueError("oldest e latest devem ser timezone-aware (use timezone.utc)")

    headers = {"Authorization": f"Bearer {token}"}
    out: List[VendaSlack] = []
    cursor: Optional[str] = None

    async with httpx.AsyncClient(timeout=timeout) as client:
        while True:
            params = {
                "channel": channel,
                "oldest": str(oldest.timestamp()),
                "latest": str(latest.timestamp()),
                "limit": "200",
            }
            if cursor:
                params["cursor"] = cursor

            resp = await client.get(SLACK_API_HISTORY, headers=headers, params=params)
            data = resp.json()
            if not data.get("ok"):
                raise SlackFetchError(f"Slack API erro: {data.get('error')}")

            for m in data.get("messages", []):
                venda = parse_message(m.get("text") or "", m.get("ts", ""))
                if venda is not None:
                    out.append(venda)

            cursor = data.get("response_metadata", {}).get("next_cursor")
            if not cursor:
                break
            await asyncio.sleep(page_sleep)

    out.sort(key=lambda v: v.timestamp_unix)
    return out


# ---------------------------------------------------------------------------
# Diagnóstico
# ---------------------------------------------------------------------------

def parser_health(vendas: List[VendaSlack]) -> dict:
    """Retorna métricas de qualidade do parser pra uma lista de vendas.

    Útil pra alertar quando um campo cai abaixo do baseline (sinal de que o
    template do bot mudou). Threshold sugerido: emitir finding 🟠 quando
    `montante_pct < 90%` ou `zoho_deal_id_pct < 85%`.
    """
    n = len(vendas)
    if n == 0:
        return {"n": 0}
    return {
        "n": n,
        "nome_pct":            round(100 * sum(1 for v in vendas if v.nome) / n, 1),
        "produto_pct":         round(100 * sum(1 for v in vendas if v.produto) / n, 1),
        "montante_nonzero_pct":round(100 * sum(1 for v in vendas if v.montante > 0) / n, 1),
        "receita_nonzero_pct": round(100 * sum(1 for v in vendas if v.receita > 0) / n, 1),
        "zoho_deal_id_pct":    round(100 * sum(1 for v in vendas if v.zoho_deal_id) / n, 1),
        # `closer_nome_pct` ≥ `closer_slack_id_pct` agora — captura tambem o
        # template relaxado (nome sem `|<@SlackID>`). Spread Slack_id - nome
        # mostra quantos vieram so com fallback.
        "closer_nome_pct":     round(100 * sum(1 for v in vendas if v.closer_nome) / n, 1),
        "closer_slack_id_pct": round(100 * sum(1 for v in vendas if v.closer_slack_id) / n, 1),
        "sdr_nome_pct":        round(100 * sum(1 for v in vendas if v.sdr_nome) / n, 1),
        "sdr_slack_id_pct":    round(100 * sum(1 for v in vendas if v.sdr_slack_id) / n, 1),
    }


# ---------------------------------------------------------------------------
# Smoke test (`python -m api._lib.receita.sources.slack`)
# ---------------------------------------------------------------------------

if __name__ == "__main__":  # pragma: no cover
    # 3 templates observados no #novas-vendas (validados contra prod).
    t_a = (
        "VENDA REALIZADA\n"
        "*:bust_in_silhouette: Nome: Tais Bertan*\n"
        ":money_with_wings: Receita: R$6.000,00 | Montante: R$36.000,00\n"
        "Closer: Helena Bracco | <@U0638374589>\n"
        "SDR: Bianca | <@U0169A213B4>"
    )
    t_b = (  # Sem Slack ID — antes ficava com closer=None
        "VENDA REALIZADA\n"
        "*:bust_in_silhouette: Trilha(o): Mariana Prates*\n"
        ":money_with_wings: Receita: R$10.000,00 | Montante: R$108.000\n"
        "Closer: Helena\n"
        "SDR: Bianca Teixeira"
    )
    t_c = (  # Markdown asterisco no fim do nome
        "VENDA REALIZADA\n"
        "*:bust_in_silhouette: Nome: Karoline*\n"
        "Receita: 15.000,00\n"
        "Closer: Marina Rocha*"
    )

    # Template A: estrito captura nome + slack_id
    m = RE_CLOSER_FULL.search(t_a)
    assert m and m.group(1) == "Helena Bracco" and m.group(2) == "U0638374589"

    # Template B: estrito NAO bate; relaxado captura so o nome
    assert RE_CLOSER_FULL.search(t_b) is None
    m = RE_CLOSER_NAME_ONLY.search(t_b)
    assert m and m.group(1) == "Helena", f"esperado Helena, got {m.group(1) if m else None!r}"
    m = RE_SDR_NAME_ONLY.search(t_b)
    assert m and m.group(1) == "Bianca Teixeira"

    # Template C: markdown asterisco
    m = RE_CLOSER_NAME_ONLY.search(t_c)
    assert m and m.group(1) == "Marina Rocha"

    # Template D: header VENDA REALIZADA! <@SlackID> | Nome (jan/2026+)
    t_d_full = (
        "> :moneybag: VENDA REALIZADA! <@U05C884B2DD> | Talita | --- |"
        "  *Funil: Ascensão* |"
    )
    m = RE_CLOSER_HEADER.search(t_d_full)
    assert m, "T-D full nao bateu"
    assert m.group(1) == "U05C884B2DD", f"slack_id errado: {m.group(1)!r}"
    assert m.group(2).strip() == "Talita", f"nome errado: {m.group(2)!r}"

    # Template D sem slack_id (só nome no header)
    t_d_name = "VENDA REALIZADA! | Talita | -----"
    m = RE_CLOSER_HEADER.search(t_d_name)
    assert m
    assert m.group(1) is None
    assert m.group(2).strip() == "Talita"

    print("OK · slack.py parser self-check passou (4 templates · CLOSER + SDR)")
