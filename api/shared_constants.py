"""Shared constants and normalization — SINGLE SOURCE OF TRUTH.

Imported by all API endpoints. Eliminates duplication of metas,
name aliases, MQL definitions, and normalization logic.
"""

import unicodedata
# NÃO importar pandas aqui: shared_constants é importado por _sync_common, que roda
# nos crons leves de sync (instalam só requests/psycopg2/dotenv). pandas na cadeia
# quebrava os syncs (ModuleNotFoundError). pd.isna substituído por checagem pura.

# ── Metas Mensais (Abril 2026) ──────────────────────────────────────
# Atualizar aqui UMA VEZ por mes. Reflete em todo o sistema.

METAS_SQUAD = {
    "faturamento": 2_606_050,
    "leads": 2_810,
    "leads_validos": 2_304,
    "mqls": 927,
    "agendamentos": 323,
    "vendas": 100,
    "ticket_medio": 26_000,
}

# Junho 2026. SDR não tem meta de fechamento (só closer) — KPI = agendamentos + faturamento.
METAS_SDR = {
    "Ana Carolina":      {"agendamentos": 90,  "faturamento": 1_100_000},
    "Vitória Camargo":    {"agendamentos": 112, "faturamento": 770_000},
    "Bianca Teixeira": {"agendamentos": 55,  "faturamento": 260_000},
    "Fernanda Teixeira":    {"agendamentos": 42,  "faturamento": 150_000},
}

METAS_CLOSER = {
    "Helena Bracco":       {"faturamento": 930_000, "fechamentos": 35},
    "Marina Rocha":     {"faturamento": 829_000, "fechamentos": 28},
    "Julia Rocha":    {"faturamento": 746_000, "fechamentos": 29},
    "João Pedro Nunes": {"faturamento": 591_000, "fechamentos": 19},
}

# ── MQL Score Definition ─────────────────────────────────────────────
MQL_SCORES = ("Qualificado", "Muito Qualificado")

# ── SDR Name Aliases (lowercase → canonical) ─────────────────────────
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
    "julia":                 "Julia Rocha",
    "bianca teixeira":       "Bianca Teixeira",
    "ana alves":               "Bianca Teixeira",
    "fernanda teixeira":          "Fernanda Teixeira",
    "fabiola souza":           "Fabiana Souto",
    "denise silva":            "Denise Fontes",
    "marina rocha":            "Marina Rocha",
    "joao pedro nunes":        "João Pedro Nunes",
    "joão pedro nunes":        "João Pedro Nunes",
}

# ── Closer Name Aliases (lowercase → canonical) ──────────────────────
CLOSER_ALIASES = {
    "júlia rocha":     "Julia Rocha",
    "julia rocha":     "Julia Rocha",
    "helena bracco":        "Helena Bracco",
    "marina rocha":      "Marina Rocha",
    "joão pedro nunes":  "João Pedro Nunes",
    "joao pedro nunes":  "João Pedro Nunes",
    "beatriz kohl":       "Beatriz Kohl",
    # CS — fusões confirmadas pelo PO (auditoria 2026-06-18 P2.1): forma curta → nome completo
    "talita":           "Talita Marques",
    "talita martins":   "Talita Marques",
    "tâmara":           "Tâmara Salgado",
    "tamara":           "Tâmara Salgado",
    "tâmara salgado": "Tâmara Salgado",
    "tamara salgado": "Tâmara Salgado",
}

# ── Product Aliases ───────────────────────────────────────────────────
PRODUCT_ALIASES = {
    "pda pro":     "PDA Pro",
    "pda starter": "PDA Starter",
    "atm":         "AUR",
}

# ── Slack user_id → nome canônico ────────────────────────────────────
# Resolve menções cruas <@U…> que aparecem em campos (ex.: Closer do
# #novas-vendas) para o nome real, em vez de gravar o ID.
SLACK_ID_TO_PESSOA = {
    "U0665FAA312": "Estefany Aragão",  # CS
}

# ── Time de CS ───────────────────────────────────────────────────────
# Pessoas do CS que fecham renovação/ascensão. Quando uma delas aparece
# como "closer" no canal comercial #novas-vendas, a venda É de CS
# (renovação por padrão) — NÃO conta como venda nova comercial.
CS_TEAM = {
    "Estefany Aragão",
}

# ── Column Name Constants ─────────────────────────────────────────────
COL_LEAD_DATE = "Data"
COL_LEAD_SDR = "SDR"
COL_LEAD_SCORE = "Score Lead"
COL_APPT_DATE = "Data do agendamento"
COL_APPT_SDR = "SDR"
COL_APPT_CLOSER = "Closer"
COL_SALE_DATE = "Data de Fechamento"
COL_SALE_CLOSER = "Closer"
COL_SALE_SDR = "SDR"
COL_SALE_AMOUNT = "Montante"
COL_SALE_CASH = "Receita"

# ── Normalization Functions ───────────────────────────────────────────


def _strip_accents(s):
    """Remove ALL accents: é→e, ã→a, ç→c. Handles any Unicode form."""
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")

_SDR_STRIPPED = {_strip_accents(k): v for k, v in SDR_ALIASES.items()}
_CLOSER_STRIPPED = {_strip_accents(k): v for k, v in CLOSER_ALIASES.items()}


def normalize_sdr(df, col):
    """Normalize SDR names — accent-insensitive, case-insensitive."""
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    keys = original.str.lower().apply(_strip_accents)
    df[col] = keys.map(_SDR_STRIPPED).fillna(original)
    return df


def normalize_closer(df, col):
    """Normalize Closer names — accent-insensitive, case-insensitive."""
    if df.empty or col not in df.columns:
        return df
    original = df[col].astype(str).str.strip()
    keys = original.str.lower().apply(_strip_accents)
    df[col] = keys.map(_CLOSER_STRIPPED).fillna(original)
    return df


def normalize_name(name):
    """Normalize a person name for fuzzy matching: lowercase, strip accents, collapse spaces."""
    s = str(name).lower().strip()
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return " ".join(s.split())


def parse_currency(s):
    """Parse Brazilian currency string to float: 'R$ 1.234,56' → 1234.56."""
    if s is None or s == "" or (isinstance(s, float) and s != s):  # None / '' / NaN
        return 0.0
    s = str(s).replace("R$", "").replace(".", "").replace(",", ".").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


# ── API4COM — email do atendente → usuario_id (papel sdr) ─────────────
# IDs Zoho conforme migration 004_usuarios.sql.
# Atendentes não-SDR (Renata, Rafael Duarte, etc) ficam fora — o sync
# guarda email_atendente mas não preenche sdr_id.
API4COM_EMAIL_TO_USUARIO_ID = {
    "bianca.teixeira@orbitaedu.com.br":      "6001041000138136001",  # Bianca Teixeira
    "carolprado@orbitaedu.com.br":   "6001041000076436003",  # Ana Carolina (Prado)
    "fabiana.souto@orbitaedu.com.br":  "6001041000138591001",  # Fabiana Souto
    "fernanda.teixeira@orbitaedu.com.br": "6001041000138155001",  # Fernanda Teixeira
    "livia.souza@orbitaedu.com.br":    "6001041000087269134",  # Lívia Souza
    "vitoria.camargo@orbitaedu.com.br": "6001041000116014011",  # Vitoria de Aguiar Camargo
}


def normalizar_telefone_br(raw):
    """Reduz qualquer telefone brasileiro a só dígitos com DDD (10 ou 11),
    sem o código de país 55 e sem zero inicial.

    Casos cobertos:
      "wa.me/5521999881122"         → "21999881122"
      "+55 (21) 99988-1122"         → "21999881122"
      "021 99988-1122"              → "21999881122"
      "5521999881122"               → "21999881122"
      "21 99988-1122"               → "21999881122"
      "021992720231"  (API4COM)     → "21992720231"

    Retorna None se não puder normalizar pra DDD+número (10 ou 11 dígitos).
    """
    if raw is None:
        return None
    s = str(raw)
    digits = "".join(ch for ch in s if ch.isdigit())
    if not digits:
        return None
    if digits.startswith("55") and len(digits) >= 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) >= 11:
        digits = digits[1:]
    if len(digits) in (10, 11):
        return digits
    return None
