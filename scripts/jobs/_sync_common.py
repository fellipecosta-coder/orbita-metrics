"""Lógica canônica COMPARTILHADA pelos scripts de sincronização.

Fonte única de verdade p/ normalização de nomes (SDR/closer), produto,
qualificação (score), funil, tipo_venda, moeda e datas — para que TODOS os
syncs (Zoho, Slack, Sheets, CS, dump) gravem os MESMOS valores canônicos.
Objetivo: manutenção + credibilidade ("os syncs conversam entre si").

Delega ao api/shared_constants.py o que já existe lá (aliases de pessoa,
PRODUCT_ALIASES, MQL_SCORES, parse_currency, API4COM_EMAIL_TO_USUARIO_ID) e
adiciona os normalizadores ESCALARES (string→string) + fallbacks que os syncs
precisam (shared_constants só tinha versões para DataFrame).

Nenhum efeito colateral / I/O — apenas funções puras (testável sem banco).
"""
from __future__ import annotations

import os
import re
import sys
import unicodedata
from datetime import datetime, timedelta

# ── importa o shared_constants (api/) como base canônica ──────────────────
_API_DIR = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "api"))
if _API_DIR not in sys.path:
    sys.path.insert(0, _API_DIR)

from shared_constants import (  # noqa: E402
    SDR_ALIASES,
    CLOSER_ALIASES,
    MQL_SCORES,  # re-export p/ quem precisar
    parse_currency,
    API4COM_EMAIL_TO_USUARIO_ID,
    SLACK_ID_TO_PESSOA,
    CS_TEAM,
)

# ── Fallback único p/ pessoa ausente (era só em sync_sheets) ──────────────
FALLBACK_PESSOA = "Não atribuído"
_VAZIOS = {"", "none", "null", "-", "nan", "não atribuído", "nao atribuido", "?",
           # poluição = NÃO-vendedor (auditoria 2026-06-18 P2.1) → 'Não atribuído'
           "orbita suporte", "não registrado", "nao registrado"}
# Menção crua do Slack (<@U…>, <#C…>). Tenta resolver pro nome via
# SLACK_ID_TO_PESSOA; se não conhecer o ID, vira FALLBACK (não polui ranking).
_SLACK_MENTION = re.compile(r"^<[@#]!?([A-Z0-9]+)(\|[^>]*)?>$")


def _resolve_slack_id(mention: str):
    """Menção '<@U…>' → nome canônico via SLACK_ID_TO_PESSOA, ou None se desconhecido."""
    m = _SLACK_MENTION.match(mention)
    return SLACK_ID_TO_PESSOA.get(m.group(1)) if m else None


# Time de CS (acento/caixa-insensível) — venda com closer do CS no canal
# comercial é renovação de CS, não venda nova comercial.
_CS_TEAM_STRIPPED = {"".join(c for c in unicodedata.normalize("NFD", n.lower())
                             if unicodedata.category(c) != "Mn") for n in CS_TEAM}


def is_cs(name) -> bool:
    """True se o nome (canônico) pertence ao time de CS."""
    if not name:
        return False
    key = "".join(c for c in unicodedata.normalize("NFD", str(name).strip().lower())
                  if unicodedata.category(c) != "Mn")
    return key in _CS_TEAM_STRIPPED


def _strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


# mapas de alias insensíveis a acento/caixa (mesma estratégia do shared_constants)
_SDR_STRIPPED = {_strip_accents(k.lower()): v for k, v in SDR_ALIASES.items()}
_CLOSER_STRIPPED = {_strip_accents(k.lower()): v for k, v in CLOSER_ALIASES.items()}


def _is_junk_pessoa(s: str) -> bool:
    """Artefato de parsing — NÃO é nome de pessoa. Ex.: separador de template
    ('-----------'), ou label de campo que vazou ('*Funil: Sessão Signature*').
    Heurística conservadora (nomes reais nunca têm ':' nem são só pontuação)."""
    t = s.strip("*_ ").strip()
    if not t:
        return True
    if not any(c.isalpha() for c in t):   # só pontuação/dashes
        return True
    if ":" in t:                           # label de campo vazou ("Funil: ...")
        return True
    return False


def _canonical_person(name, alias_stripped: dict) -> str:
    """Resolve um nome de pessoa ao canônico via aliases (acento/caixa-insensível).
    Ausente/placeholder/lixo → FALLBACK_PESSOA. Sem alias → original limpo (preservado,
    para o validador sinalizar e o alias ser adicionado depois — nunca inventa)."""
    if name is None:
        return FALLBACK_PESSOA
    s = " ".join(str(name).split())  # colapsa espaços
    if not s or s.lower() in _VAZIOS or _is_junk_pessoa(s):
        return FALLBACK_PESSOA
    if _SLACK_MENTION.match(s):
        resolvido = _resolve_slack_id(s)
        if not resolvido:
            return FALLBACK_PESSOA  # menção Slack desconhecida
        s = resolvido
    key = _strip_accents(s.lower())
    return alias_stripped.get(key, s)


def canonical_sdr(name) -> str:
    """Nome canônico de SDR (alias-resolved; 'Não atribuído' se vazio)."""
    return _canonical_person(name, _SDR_STRIPPED)


def canonical_closer(name) -> str:
    """Nome canônico de closer (alias-resolved; 'Não atribuído' se vazio)."""
    return _canonical_person(name, _CLOSER_STRIPPED)


def _alias_or_none(name, alias_stripped: dict):
    """Resolve alias mas PRESERVA None/vazio — p/ colunas onde 'sem pessoa ainda'
    é legítimo (leads/agendamentos/perdidos). Use canonical_* quando NOT NULL."""
    if name is None:
        return None
    s = " ".join(str(name).split())
    if not s or s.lower() in _VAZIOS or _is_junk_pessoa(s):
        return None
    if _SLACK_MENTION.match(s):
        resolvido = _resolve_slack_id(s)
        if not resolvido:
            return None
        s = resolvido
    return alias_stripped.get(_strip_accents(s.lower()), s)


def alias_sdr(name):
    return _alias_or_none(name, _SDR_STRIPPED)


def alias_closer(name):
    return _alias_or_none(name, _CLOSER_STRIPPED)


def is_alias_conhecido(name, papel: str = "sdr") -> bool:
    """True se o nome já está mapeado nos aliases (usado pelo validador)."""
    if name is None:
        return False
    if _is_junk_pessoa(str(name)):
        return True  # artefato de parsing é estado conhecido (vira 'Não atribuído')
    key = _strip_accents(str(name).strip().lower())
    if key in _VAZIOS:
        return True  # 'Não atribuído' é estado conhecido
    return key in (_SDR_STRIPPED if papel == "sdr" else _CLOSER_STRIPPED)


# ── Produto ───────────────────────────────────────────────────────────────
# AUTORIDADE ÚNICA de produto p/ TODAS as fontes (Zoho, Slack comercial, Slack CS).
# Os 5 oficiais = dimensão `produtos` do Hub da Trilha; alinhado a
# f_produto_canonico (migration 020). Canônico de Aurora = "Aurora" (não "AUR").
# Em ascensão 'X → Y', o produto é o ALVO Y. Vazio/desconhecido → None.
def canonical_produto(v) -> str | None:
    """PDA Starter · PDA Pro · Mentoria Semestral · Mentoria Anual · Aurora."""
    if v is None:
        return None
    s = str(v)
    for sep in ("→", "->"):          # 'PDA Pro → Aurora' = ascensão → produto = alvo
        if sep in s:
            s = s.split(sep)[-1]
            break
    low = _strip_accents(s).strip().lower()
    if not low:
        return None
    if "starter" in low:
        return "PDA Starter"
    if "pda pro" in low or low == "pro":
        return "PDA Pro"
    if "aurora" in low or re.search(r"\batm\b", low):  # 'AUR', '*AUR - 2ª cadeira*'
        return "Aurora"
    if "anual" in low:
        return "Mentoria Anual"
    if "semestral" in low:
        return "Mentoria Semestral"
    return None


# ── Qualificação / score ──────────────────────────────────────────────────
def canonical_qualificacao(v) -> str:
    """Score canônico. Vazio → 'Sem ScoreLead' (mesma regra de leads/vendas;
    corrige a divergência onde `perdidos` não normalizava)."""
    if v is None:
        return "Sem ScoreLead"
    low = str(v).strip().lower()
    if not low:
        return "Sem ScoreLead"
    if "muito" in low:
        return "Muito Qualificado"
    if "semi" in low or "desqualif" in low:
        return "Semi Desqualificado"
    if "qualific" in low:
        return "Qualificado"
    if "neutro" in low:
        return "Neutro"
    return "Sem ScoreLead"


# ── Forma de pagamento ──────────────────────────────────────────────────────
def canonical_pagamento(v) -> str | None:
    if v is None or not str(v).strip():
        return None
    low = str(v).lower()
    if "pix" in low and "recor" in low:
        return "Pix + Recorrência"
    if "pix" in low:
        return "Pix"
    if "cart" in low or "crédito" in low or "credito" in low:
        return "Cartão de Crédito"
    if "recor" in low:
        return "Recorrência"
    if "boleto" in low:
        return "Boleto"
    return None


# ── Funil ─────────────────────────────────────────────────────────────────
def canonical_funil(v) -> str | None:
    if v is None or not str(v).strip():
        return None
    low = str(v).lower()
    if "signature oficial" in low or "signature oficial" in low:
        return "Sessão Signature Oficial"
    if "elementor" in low:
        return "Sessão Signature Elementor"
    if "funil isca" in low:
        return "Sessão Signature Funil Isca"
    if "teste c" in low:
        return "Sessão Signature Teste C"
    if "signature" in low or "signature" in low:
        return "Sessão Signature"
    if "aplicação direta oficial" in low or "aplicacao direta oficial" in low:
        return "Aplicação Direta Oficial"
    if "aplicação direta" in low or "aplicacao direta" in low:
        return "Aplicação Direta"
    if "webin" in low:
        return "Webinário"
    if "social selling" in low:
        return "Social Selling"
    if "palestra" in low:
        return "palestrapati"
    if "antigo" in low:
        return "Fluxo antigo"
    if "desconhecido" in low:
        return "Funil Desconhecido"
    return "Outro"


# ── tipo_venda (a partir do campo Funil/categoria do Slack) ─────────────────
def funil_to_tipo_venda(v) -> str:
    """Texto 'Funil:'/categoria/tipo → tipo_venda canônico {Nova,Renovacao,Ascensao}.
    AUTORIDADE ÚNICA p/ todas as fontes; alinhado a f_tipo_venda_canonico (migration 020).
    Cobre: Renovação/renovacao_atm; Ascensão/Migração/Sócio·2ª Cadeira/PDA→AUR.
    Default 'Nova' (canal de vendas novas; preserva compat. com a VIEW hub)."""
    if v is None:
        return "Nova"
    low = _strip_accents(str(v).lower())
    if "renova" in low:
        return "Renovacao"
    # "2ª cadeira" = nova cadeira p/ sócio existente = Ascensão. NÃO casar só "socio":
    # no funil comercial "Sócio/Membro" é venda Nova (aquisição de sócio).
    if "ascens" in low or "migra" in low or "cadeira" in low:
        return "Ascensao"
    return "Nova"


# ── Moeda ───────────────────────────────────────────────────────────────────
def parse_money(v) -> float:
    """Wrapper canônico sobre shared_constants.parse_currency: 'R$ 1.234,56'→1234.56."""
    return parse_currency(v)


# ── Datas ───────────────────────────────────────────────────────────────────
_DATE_FORMATS = ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y")


def parse_date_iso(v) -> str | None:
    """Qualquer formato BR/ISO conhecido → 'YYYY-MM-DD'. Inválido/fora de
    faixa (2020–2100) → None. Unifica os parse_date espalhados nos syncs."""
    if v is None:
        return None
    s = str(v).strip()
    if not s:
        return None
    if len(s) >= 10 and ("T" in s or " " in s):
        s = s[:10]
    for fmt in _DATE_FORMATS:
        try:
            d = datetime.strptime(s[:10], fmt).date()
            if 2020 <= d.year <= 2100:
                return d.isoformat()
        except ValueError:
            continue
    return None


def now_brt():
    return datetime.utcnow() - timedelta(hours=3)


# ── Resolução de usuario_id (corrige sdr_id/closer_id sempre 'unknown') ─────
# Mapa nome-canônico → usuario_id (Zoho), derivado do API4COM_EMAIL_TO_USUARIO_ID
# + aliases. Centraliza p/ os syncs preencherem o id em vez de 'unknown'.
_EMAIL_LOCAL_TO_ID = {e.split("@")[0]: uid for e, uid in API4COM_EMAIL_TO_USUARIO_ID.items()}
NOME_CANONICO_TO_USUARIO_ID = {
    "Bianca Teixeira": API4COM_EMAIL_TO_USUARIO_ID.get("bianca.teixeira@orbitaedu.com.br"),
    "Ana Carolina":      API4COM_EMAIL_TO_USUARIO_ID.get("carolprado@orbitaedu.com.br"),
    "Fabiana Souto":     API4COM_EMAIL_TO_USUARIO_ID.get("fabiana.souto@orbitaedu.com.br"),
    "Fernanda Teixeira":    API4COM_EMAIL_TO_USUARIO_ID.get("fernanda.teixeira@orbitaedu.com.br"),
    "Lívia Souza":       API4COM_EMAIL_TO_USUARIO_ID.get("livia.souza@orbitaedu.com.br"),
    "Vitória Camargo":    API4COM_EMAIL_TO_USUARIO_ID.get("vitoria.camargo@orbitaedu.com.br"),
}


def resolve_usuario_id(nome_canonico) -> str:
    """usuario_id (Zoho) a partir do nome canônico; 'unknown' se desconhecido.
    Cobre só quem está mapeado no shared_constants — o validador lista os faltantes."""
    if not nome_canonico:
        return "unknown"
    return NOME_CANONICO_TO_USUARIO_ID.get(nome_canonico) or "unknown"


__all__ = [
    "FALLBACK_PESSOA", "canonical_sdr", "canonical_closer", "alias_sdr", "alias_closer",
    "is_alias_conhecido", "is_cs",
    "canonical_produto", "canonical_qualificacao", "canonical_pagamento",
    "canonical_funil", "funil_to_tipo_venda", "parse_money", "parse_date_iso",
    "now_brt", "resolve_usuario_id", "NOME_CANONICO_TO_USUARIO_ID", "MQL_SCORES",
]
