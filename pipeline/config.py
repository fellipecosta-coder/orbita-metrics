"""Single Source of Truth — metas, aliases, constantes.

TODAS as outras partes do sistema importam daqui.
Elimina duplicacao entre dashboard_data.py, individual_data.py, config.ts.
"""

from datetime import datetime, timedelta, timezone

BRT = timezone(timedelta(hours=-3))

def today_brt():
    return (datetime.utcnow() - timedelta(hours=3)).date()

# ── Metas Abril 2026 ───────────────────────────────────────────────────

METAS_SQUAD = {
    "faturamento": 2_606_050,
    "leads": 2_810,
    "leads_validos": 2_304,
    "mqls": 927,
    "agendamentos": 323,
    "vendas": 100,
    "ticket_medio": 26_000,
}

METAS_SDR = {
    "Ana Carolina":   {"agendamentos": 108, "fechamentos": 34, "faturamento": 930_000},
    "Lívia Souza":    {"agendamentos": 108, "fechamentos": 26, "faturamento": 660_000},
    "Vitória Camargo": {"agendamentos": 108, "fechamentos": 18, "faturamento": 430_000},
}

METAS_CLOSER = {
    "Helena Bracco":        {"faturamento": 755_000, "fechamentos": 30},
    "Marina Rocha":      {"faturamento": 755_000, "fechamentos": 28},
    "Julia Rocha":     {"faturamento": 661_050, "fechamentos": 24},
    "João Pedro Nunes":  {"faturamento": 435_000, "fechamentos": 18},
}

# Metas por granularidade
META_SDR_DIARIA = 6
META_SDR_SEMANAL = 27
META_TEAM_DIARIA = 16
META_TEAM_SEMANAL = 81
META_CONVERSAO_LEADS_AGEND = 14.85

METAS_BY_PERIOD = {
    "today":     {"faturamento": round(2_606_050/22), "leads": round(2_810/22), "mqls": round(927/22), "agendamentos": 16, "vendas": round(100/22)},
    "yesterday": {"faturamento": round(2_606_050/22), "leads": round(2_810/22), "mqls": round(927/22), "agendamentos": 16, "vendas": round(100/22)},
    "this_week": {"faturamento": round(2_606_050/4.4), "leads": round(2_810/4.4), "mqls": round(927/4.4), "agendamentos": 81, "vendas": round(100/4.4)},
    "last_week": {"faturamento": round(2_606_050/4.4), "leads": round(2_810/4.4), "mqls": round(927/4.4), "agendamentos": 81, "vendas": round(100/4.4)},
}

# ── Aliases ─────────────────────────────────────────────────────────────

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

PRODUCT_CANONICAL = {
    "pda pro":     "PDA Pro",
    "pda starter": "PDA Starter",
    "atm":         "AUR",
}

# ── Scores ──────────────────────────────────────────────────────────────

MQL_SCORES = ("Qualificado", "Muito Qualificado")
VALID_LEAD_SCORES = ("Qualificado", "Muito Qualificado", "Neutro")

# ── Sheets ──────────────────────────────────────────────────────────────

SPREADSHEET_NAME = "Planilha Unificada | Datalake Órbita (nova)"
SPREADSHEET_ID = "1DemoOrbitaPlanilhaFicticiaExemplo000000000"

SHEET_NAMES = {
    "leads": "Leads",
    "appointments": "Agendamentos",
    "sales": "Vendas",
    "ads": "Tráfego",
    "attendance": "Comparecimentos",
    "lost": "Perdidos",
    "disqualified": "Desqualificados",
    "umbler": "Relatório Umbler Fev-Mar",
}

# ── Column mappings ─────────────────────────────────────────────────────

COL = {
    "lead_date": "Data",
    "lead_name": "Nome",
    "lead_sdr": "SDR",
    "lead_score": "Score Lead",
    "lead_phone": "Telefone",
    "appt_date": "Data do agendamento",
    "appt_sdr": "SDR",
    "appt_lead": "Nome do Lead",
    "appt_closer": "Closer",
    "sale_date": "Data de Fechamento",
    "sale_amount": "Montante",
    "sale_cash": "Receita",
    "sale_closer": "Closer",
    "sale_lead": "Nome do Lead",
    "sale_product": "Produto",
    "sale_sdr": "SDR",
    "sale_payment": "Método de Pagamento",
    "ads_date": "Date",
    "ads_spend": "Spend (Cost, Amount Spent)",
    "ads_leads": "Action FB Pixel Lead (Offsite Conversion)",
    "att_status": "Status",
    "att_sdr": "SDR (Pré-Vendas)",
    "att_closer": "Closer (Vendas)",
    "att_date": "Data do Agendamento",
    "lost_date": "Data",
    "lost_reason": "Motivo da Perda",
    "lost_sdr": "SDR",
}

# ── Umbler ──────────────────────────────────────────────────────────────

UMBLER_BASE = "https://app-utalk.umbler.com/api"
UMBLER_ORG = "aTBZKmY9Efgw_lLY"

# ── Business days helpers ───────────────────────────────────────────────

def count_biz_days(start, end):
    """Conta dias uteis (seg-sex) entre start e end (inclusive)."""
    count = 0
    d = start
    while d <= end:
        if d.weekday() < 5:
            count += 1
        d += timedelta(days=1)
    return count

def month_biz_days(year, month):
    """Total de dias uteis no mes."""
    from calendar import monthrange
    _, last = monthrange(year, month)
    start = datetime(year, month, 1).date()
    end = datetime(year, month, last).date()
    return count_biz_days(start, end)
