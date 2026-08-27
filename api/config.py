"""Application configuration and constants."""

import os

# Google Sheets
SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SHEET_LEADS = "Leads"
SHEET_APPOINTMENTS = "Agendamentos"
SHEET_SALES = "Vendas"

# Column mappings — Leads
COL_LEAD_DATE = "Data"
COL_LEAD_NAME = "Nome"
COL_LEAD_SDR = "SDR"
COL_LEAD_SCORE = "Score Lead"
MQL_SCORES = ("Qualificado", "Muito Qualificado")

# Column mappings — Appointments
COL_APPOINTMENT_DATE = "Data do agendamento"
COL_APPOINTMENT_SDR = "SDR"
COL_APPOINTMENT_LEAD_NAME = "Nome do Lead"

# Column mappings — Sales
COL_SALE_DATE = "Data de Fechamento"
COL_SALE_AMOUNT = "Montante"
COL_SALE_CLOSER = "Closer"
COL_SALE_LEAD_NAME = "Nome do Lead"

# Thresholds (from PRD section 6)
MQL_RATE_TARGET = 0.40
SDR_CONVERSION_ALERT = 0.20
SDR_MQL_RATE_ALERT = 0.30
DIRTY_APPOINTMENT_ALERT = 0.25
DAILY_LEADS_MIN = 40
SDR_DAILY_LEADS_MIN = 10
MORNING_LEADS_MIN = 10  # minimum leads expected by 11h

# SDR name aliases — maps alternate names to canonical name
SDR_ALIASES = {
    # Vitoria Aguiar -> Vitória Camargo
    "Vitoria Aguiar": "Vitória Camargo",
    "Vitória Aguiar": "Vitória Camargo",
    # Vitória Nogueira -> VItória Nogueira (canonical)
    "Vitoria Nogueira": "VItória Nogueira",
    "Vitória Nogueira": "VItória Nogueira",
}

# Slack
SLACK_WEBHOOK_URL_VAR = "SLACK_WEBHOOK_URL"
DASHBOARD_URL = os.getenv("DASHBOARD_URL", "http://localhost:3000")

# Secrets (env vars)
GOOGLE_CREDENTIALS_VAR = "GOOGLE_CREDENTIALS"
SLACK_BOT_TOKEN_VAR = "SLACK_BOT_TOKEN"

# Zoho CRM (env vars — nunca coloque os valores aqui)
ZOHO_CLIENT_ID_VAR     = "ZOHO_CLIENT_ID"
ZOHO_CLIENT_SECRET_VAR = "ZOHO_CLIENT_SECRET"
ZOHO_REFRESH_TOKEN_VAR = "ZOHO_REFRESH_TOKEN"
ZOHO_DATA_CENTER_VAR   = "ZOHO_DATA_CENTER"  # com | eu | in | au | jp | ca

# TL;DV
TLDV_API_KEY_VAR = "TLDV_API_KEY"
TLDV_SLACK_WEBHOOK_URL_VAR = "TLDV_SLACK_WEBHOOK_URL"

# Cal.com
CAL_API_KEY_VAR = "CAL_API_KEY"
CAL_WEBHOOK_SECRET_VAR = "CAL_WEBHOOK_SECRET"
CAL_SLACK_WEBHOOK_URL_VAR = "CAL_SLACK_WEBHOOK_URL"

# Column mappings — Appointments (extended)
COL_APPOINTMENT_MONTH = "Mês de agendamento"
COL_APPOINTMENT_CLOSER = "Closer"

# Column mappings — Sales (extended)
COL_SALE_MONTH = "Mês do fechamento"
COL_SALE_PRODUCT = "Produto"
COL_SALE_SDR = "SDR"

# ===================== EQUIPE ===============================

SDRS = {
    'Julia Rocha': {
        'slack_id': 'U04579D818F',
        'squad': 1,
        'aliases': ['Júlia Rocha', 'Júlia', 'Julia Rocha']
    },
    'Ana Carolina': {
        'slack_id': 'U0A48163C97',
        'squad': 1,
        'aliases': ['Ana Carolina']
    },
    'Lívia Souza': {
        'slack_id': 'U037A3FC522',
        'squad': 2,
        'aliases': ['Livia Souza', 'Lívia Souza']
    },
    'Vitória Camargo': {
        'slack_id': 'U0804D3C0E3',
        'squad': 2,
        'aliases': ['Vitoria Camargo', 'Vitoria de Aguiar Camargo', 'Vitória Camargo']
    },
}

CLOSERS = {
    'Helena Bracco': {
        'slack_id': 'U0FE2DD58B0',
        'squad': 1,
        'aliases': ['Helena Bracco']
    },
    'Marina Rocha': {
        'slack_id': 'U012F7CB0FD',
        'squad': 1,
        'aliases': ['Marina Rocha']
    },
    'Beatriz Kohl': {
        'slack_id': 'U0A957823DF',
        'squad': 2,
        'aliases': ['Beatriz Kohl']
    },
    'João Pedro Nunes': {
        'slack_id': 'U057E824837',
        'squad': 2,
        'aliases': ['João Pedro Nunes', 'João Pedro']
    },
}

# ===================== METAS MENSAIS ========================

METAS_SDR = {
    'Julia Rocha': {
        'agendamentos': 60,
        'fechamentos': 25,
        'faturamento': 630000,
        'mix_pro': 13,
        'mix_starter': 12,
        'mix_atm': 0
    },
    'Ana Carolina': {
        'agendamentos': 75,
        'fechamentos': 26,
        'faturamento': 720000,
        'mix_pro': 14,
        'mix_starter': 12,
        'mix_atm': 1
    },
    'Lívia Souza': {
        'agendamentos': 50,
        'fechamentos': 18,
        'faturamento': 450000,
        'mix_pro': 10,
        'mix_starter': 8,
        'mix_atm': 0
    },
    'Vitória Camargo': {
        'agendamentos': 45,
        'fechamentos': 9,
        'faturamento': 220000,
        'mix_pro': 0,
        'mix_starter': 0,
        'mix_atm': 0
    },
}

METAS_CLOSER = {
    'Helena Bracco': {
        'faturamento': 650000,
        'fechamentos': 26,
        'conversao_min': 0.65
    },
    'Marina Rocha': {
        'faturamento': 700000,
        'fechamentos': 26,
        'conversao_min': 0.65
    },
    'Beatriz Kohl': {
        'faturamento': 420000,
        'fechamentos': 18,
        'conversao_min': 0.55
    },
    'João Pedro Nunes': {
        'faturamento': 300000,
        'fechamentos': 12,
        'conversao_min': 0.50
    },
}

# Super Metas por Squad
SUPER_METAS = {
    'meta_110': {'squad1': 1480000, 'squad2': 820000, 'total': 2300000},
    'meta_120': {'squad1': 1600000, 'squad2': 900000, 'total': 2500000},
}

# Meta 100% por Squad
META_SQUAD = {
    'squad1': 1350000,
    'squad2': 724000,
    'total': 2073891,
}
