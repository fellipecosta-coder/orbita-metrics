"""Canonicalização de pessoa (SDR/closer) para os endpoints Vercel que leem
Google Sheets cru (reunioes_data, daily_control, individual_data, umbler_realtime).

PROBLEMA: esses endpoints resolviam nomes com dicts `*_ALIASES` locais e
minúsculos (1–6 entradas) → SDR/closer fragmentados, divergindo dos rankings do
hub canônico (VIEW `hub`, migration 018). Ex.: "Júlia Rocha" vs "Julia Rocha",
"Vitoria de Aguiar Camargo" vs "Vitória Camargo".

ESTE módulo replica a MESMA resolução de `scripts/jobs/_sync_common.py`
(canonical_sdr/canonical_closer), que por sua vez espelha a VIEW `hub`:
  alias (acento/caixa-insensível) → nome canônico; menção Slack <@UID> resolvida
  via SLACK_ID_TO_PESSOA; vazio/placeholder → 'Não atribuído'; sem alias → original
  limpo (NUNCA inventa — preserva p/ o alias ser adicionado depois).

POR QUE DUPLICADO (e não importado de shared_constants):
  `api/shared_constants.py` está no .vercelignore (um api/*.py de topo viraria uma
  Serverless Function e estouraria o limite de 12 do Hobby). `api/services/` é
  bundlado e importável. Para garantir ZERO DRIFT, há teste de paridade em
  `scripts/jobs/test_canonical_pessoa_parity.py` que compara este módulo com
  `_sync_common` numa bateria de nomes.

Funções PURAS — sem I/O, sem pandas.
"""
from __future__ import annotations

import re
import unicodedata

# ── Aliases (espelho de api/shared_constants.py) ───────────────────────────
# lowercase → canônico. Mantidos idênticos ao shared_constants (parity test).
SDR_ALIASES = {
    "vitoria aguiar":           "Vitória Camargo",
    "vitória aguiar":           "Vitória Camargo",
    "vitoria de aguiar camargo": "Vitória Camargo",
    "vitoria camargo":          "Vitória Camargo",
    "vitoria nogueira":         "Vitória Nogueira",
    "vitória nogueira":         "Vitória Nogueira",
    "julia rocha":           "Julia Rocha",
    "júlia rocha":           "Julia Rocha",
    "livia souza":             "Lívia Souza",
    "lívia souza":             "Lívia Souza",
    "ana carolina":            "Ana Carolina",
    "júlia":                 "Julia Rocha",
    "bianca teixeira":       "Bianca Teixeira",
    "ana alves":               "Bianca Teixeira",
    "fernanda teixeira":          "Fernanda Teixeira",
    "fabiola souza":           "Fabiana Souto",
    "denise silva":            "Denise Fontes",
    "marina rocha":            "Marina Rocha",
    "joao pedro nunes":        "João Pedro Nunes",
    "joão pedro nunes":        "João Pedro Nunes",
}

CLOSER_ALIASES = {
    "júlia rocha":     "Julia Rocha",
    "julia rocha":     "Julia Rocha",
    "helena bracco":        "Helena Bracco",
    "marina rocha":      "Marina Rocha",
    "joão pedro nunes":  "João Pedro Nunes",
    "joao pedro nunes":  "João Pedro Nunes",
    "beatriz kohl":       "Beatriz Kohl",
}

# Slack user_id → nome canônico (resolve menções cruas <@U…>).
SLACK_ID_TO_PESSOA = {
    "U0665FAA312": "Estefany Aragão",  # CS
}

# ── Resolução (espelho de _sync_common._canonical_person) ──────────────────
FALLBACK_PESSOA = "Não atribuído"
_VAZIOS = {"", "none", "null", "-", "nan", "não atribuído", "nao atribuido", "?"}
_SLACK_MENTION = re.compile(r"^<[@#]!?([A-Z0-9]+)(\|[^>]*)?>$")


def _strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


_SDR_STRIPPED = {_strip_accents(k.lower()): v for k, v in SDR_ALIASES.items()}
_CLOSER_STRIPPED = {_strip_accents(k.lower()): v for k, v in CLOSER_ALIASES.items()}


def _resolve_slack_id(mention: str):
    m = _SLACK_MENTION.match(mention)
    return SLACK_ID_TO_PESSOA.get(m.group(1)) if m else None


def _canonical_person(name, alias_stripped: dict) -> str:
    if name is None:
        return FALLBACK_PESSOA
    s = " ".join(str(name).split())  # colapsa espaços
    if not s or s.lower() in _VAZIOS:
        return FALLBACK_PESSOA
    if _SLACK_MENTION.match(s):
        resolvido = _resolve_slack_id(s)
        if not resolvido:
            return FALLBACK_PESSOA  # menção Slack desconhecida
        s = resolvido
    return alias_stripped.get(_strip_accents(s.lower()), s)


def canonical_sdr(name) -> str:
    """Nome canônico de SDR (alias-resolved; 'Não atribuído' se vazio)."""
    return _canonical_person(name, _SDR_STRIPPED)


def canonical_closer(name) -> str:
    """Nome canônico de closer (alias-resolved; 'Não atribuído' se vazio)."""
    return _canonical_person(name, _CLOSER_STRIPPED)


__all__ = ["canonical_sdr", "canonical_closer", "FALLBACK_PESSOA",
           "SDR_ALIASES", "CLOSER_ALIASES", "SLACK_ID_TO_PESSOA"]
