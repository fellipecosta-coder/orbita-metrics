"""Weekly individual report service — computes SDR/Closer metrics and builds messages.

Sends individual DM reports to each team member with their weekly performance
compared to monthly goals.
"""

from datetime import datetime, timedelta
from typing import Optional
import unicodedata
import logging

import pandas as pd

from api.config import (
    COL_APPOINTMENT_DATE,
    COL_APPOINTMENT_SDR,
    COL_APPOINTMENT_CLOSER,
    COL_SALE_DATE,
    COL_SALE_AMOUNT,
    COL_SALE_CLOSER,
    COL_SALE_PRODUCT,
    COL_SALE_SDR,
    SDRS,
    CLOSERS,
    METAS_SDR,
    METAS_CLOSER,
)

logger = logging.getLogger(__name__)


# ===================== UTILIDADES ===========================

def normalize_str(s: Optional[str]) -> str:
    """Normalize string: lowercase, strip whitespace, remove accents."""
    if not s:
        return ''
    normalized = unicodedata.normalize('NFD', str(s).strip())
    return ''.join(c for c in normalized if unicodedata.category(c) != 'Mn').lower()


def match_nome(valor_planilha: str, aliases: list[str]) -> bool:
    """Check if a spreadsheet value matches any of the aliases."""
    norm = normalize_str(valor_planilha)
    return any(normalize_str(alias) == norm for alias in aliases)


def format_money(value: float) -> str:
    """Format value as Brazilian currency without decimals."""
    return f"{value:,.0f}".replace(",", ".")


def format_date(date: datetime) -> str:
    """Format date as dd/MM."""
    return date.strftime("%d/%m")


def get_indicator(pct: float) -> str:
    """Return emoji indicator based on percentage."""
    if pct >= 100:
        return '✅'
    if pct >= 70:
        return '🟡'
    return '🔴'


def get_progress_bar(pct: float) -> str:
    """Return a visual progress bar."""
    filled = min(round(pct / 10), 10)
    empty = 10 - filled
    return '▓' * filled + '░' * empty


def get_status_semana(media_pct: float) -> dict:
    """Return emoji and motivational text based on average percentage."""
    if media_pct >= 100:
        return {
            'emoji': '🔥',
            'status_texto': '🏆 *Semana incrível!* Você tá voando! Mantém esse ritmo que a meta é sua. 💪'
        }
    elif media_pct >= 80:
        return {
            'emoji': '💪',
            'status_texto': '👏 *Boa semana!* Quase lá — um empurrãozinho extra e você bate a meta. Bora! 🚀'
        }
    elif media_pct >= 50:
        return {
            'emoji': '⚡',
            'status_texto': '⚡ *Semana ok, mas dá pra mais!* Foco nos ajustes abaixo pra acelerar na próxima.'
        }
    else:
        return {
            'emoji': '📉',
            'status_texto': '😤 *Semana abaixo do esperado.* Mas calma — ainda dá tempo de virar. Bora ajustar e voltar com tudo! 💪'
        }


# ===================== CÁLCULOS DE PERÍODO ==================

def calcular_semanas_uteis(ano: int, mes: int) -> int:
    """Calculate the number of business weeks in a month."""
    primeiro = datetime(ano, mes, 1)
    if mes == 12:
        ultimo = datetime(ano + 1, 1, 1) - timedelta(days=1)
    else:
        ultimo = datetime(ano, mes + 1, 1) - timedelta(days=1)

    dias_uteis = 0
    d = primeiro
    while d <= ultimo:
        if d.weekday() < 5:  # Mon-Fri
            dias_uteis += 1
        d += timedelta(days=1)

    return max(1, (dias_uteis + 4) // 5)  # ceil(dias_uteis / 5)


def get_semana_atual_do_mes(hoje: datetime) -> int:
    """Return which business week of the month we're in (1-indexed)."""
    primeiro = datetime(hoje.year, hoje.month, 1)
    dias_uteis_ate_hoje = 0

    d = primeiro
    while d <= hoje:
        if d.weekday() < 5:
            dias_uteis_ate_hoje += 1
        d += timedelta(days=1)

    return max(1, (dias_uteis_ate_hoje + 4) // 5)


def get_periodo_semana(hoje: datetime) -> tuple[datetime, datetime]:
    """Return start (Monday) and end (Friday) of current week."""
    dia = hoje.weekday()
    diff_segunda = -dia if dia < 5 else -dia  # go back to Monday

    inicio = hoje + timedelta(days=diff_segunda)
    inicio = inicio.replace(hour=0, minute=0, second=0, microsecond=0)

    fim = inicio + timedelta(days=4)
    fim = fim.replace(hour=23, minute=59, second=59, microsecond=999999)

    return inicio, fim


def calcular_meta_semanal_sdr(meta_mensal: dict, semanas_uteis: int) -> dict:
    """Calculate weekly targets for SDR from monthly goals."""
    return {
        'agendamentos': meta_mensal['agendamentos'] / semanas_uteis,
        'fechamentos': meta_mensal['fechamentos'] / semanas_uteis,
        'faturamento': meta_mensal['faturamento'] / semanas_uteis,
    }


def calcular_meta_semanal_closer(meta_mensal: dict, semanas_uteis: int) -> dict:
    """Calculate weekly targets for Closer from monthly goals."""
    return {
        'faturamento': meta_mensal['faturamento'] / semanas_uteis,
        'fechamentos': meta_mensal['fechamentos'] / semanas_uteis,
    }


# ===================== CÁLCULOS DE MÉTRICAS ==================

def calcular_metricas_sdr(
    nome: str,
    info: dict,
    dados_ag: pd.DataFrame,
    dados_vd: pd.DataFrame,
    inicio_semana: datetime,
    fim_semana: datetime,
    mes_atual: int,
    ano_atual: int,
) -> dict:
    """Calculate SDR metrics: appointments and sales attributed to SDR."""
    aliases = info['aliases']

    # --- Agendamentos ---
    ag_semana = 0
    ag_mes = 0

    if not dados_ag.empty and COL_APPOINTMENT_DATE in dados_ag.columns and COL_APPOINTMENT_SDR in dados_ag.columns:
        for _, row in dados_ag.iterrows():
            sdr = normalize_str(row.get(COL_APPOINTMENT_SDR, ''))
            if not match_nome(row.get(COL_APPOINTMENT_SDR, ''), aliases):
                continue

            data_ag = row.get(COL_APPOINTMENT_DATE)
            if pd.isna(data_ag):
                continue

            if isinstance(data_ag, str):
                try:
                    data_ag = pd.to_datetime(data_ag, dayfirst=True)
                except:
                    continue

            if data_ag.month == mes_atual and data_ag.year == ano_atual:
                ag_mes += 1
                if inicio_semana <= data_ag <= fim_semana:
                    ag_semana += 1

    # --- Fechamentos, Faturamento e Mix de Produtos (via coluna SDR em Vendas) ---
    fech_semana = 0
    fech_mes = 0
    fat_semana = 0.0
    fat_mes = 0.0
    mix_pro = 0
    mix_starter = 0
    mix_atm = 0
    mix_outro = 0

    if not dados_vd.empty and COL_SALE_DATE in dados_vd.columns:
        sdr_col = COL_SALE_SDR if COL_SALE_SDR in dados_vd.columns else None

        if sdr_col:
            for _, row in dados_vd.iterrows():
                if not match_nome(row.get(sdr_col, ''), aliases):
                    continue

                data_fech = row.get(COL_SALE_DATE)
                if pd.isna(data_fech):
                    continue

                if isinstance(data_fech, str):
                    try:
                        data_fech = pd.to_datetime(data_fech, dayfirst=True)
                    except:
                        continue

                montante = _parse_amount(row.get(COL_SALE_AMOUNT, 0))
                produto = normalize_str(row.get(COL_SALE_PRODUCT, ''))

                if data_fech.month == mes_atual and data_fech.year == ano_atual:
                    fech_mes += 1
                    fat_mes += montante

                    # Mix counting
                    if 'pro' in produto or 'anual' in produto or 'mentoria' in produto:
                        mix_pro += 1
                    elif 'starter' in produto:
                        mix_starter += 1
                    elif 'atm' in produto:
                        mix_atm += 1
                    else:
                        mix_outro += 1

                    if inicio_semana <= data_fech <= fim_semana:
                        fech_semana += 1
                        fat_semana += montante

    return {
        'ag_semana': ag_semana,
        'ag_mes': ag_mes,
        'fech_semana': fech_semana,
        'fech_mes': fech_mes,
        'fat_semana': fat_semana,
        'fat_mes': fat_mes,
        'mix_pro': mix_pro,
        'mix_starter': mix_starter,
        'mix_atm': mix_atm,
        'mix_outro': mix_outro,
    }


def calcular_metricas_closer(
    nome: str,
    info: dict,
    dados_ag: pd.DataFrame,
    dados_vd: pd.DataFrame,
    inicio_semana: datetime,
    fim_semana: datetime,
    mes_atual: int,
    ano_atual: int,
) -> dict:
    """Calculate Closer metrics: appointments received, sales, and conversion."""
    aliases = info['aliases']

    # --- Agendamentos recebidos (pela coluna Closer em Agendamentos) ---
    ag_recebidos_semana = 0
    ag_recebidos_mes = 0

    if not dados_ag.empty and COL_APPOINTMENT_DATE in dados_ag.columns:
        closer_col = COL_APPOINTMENT_CLOSER if COL_APPOINTMENT_CLOSER in dados_ag.columns else None

        if closer_col:
            for _, row in dados_ag.iterrows():
                if not match_nome(row.get(closer_col, ''), aliases):
                    continue

                data_ag = row.get(COL_APPOINTMENT_DATE)
                if pd.isna(data_ag):
                    continue

                if isinstance(data_ag, str):
                    try:
                        data_ag = pd.to_datetime(data_ag, dayfirst=True)
                    except:
                        continue

                if data_ag.month == mes_atual and data_ag.year == ano_atual:
                    ag_recebidos_mes += 1
                    if inicio_semana <= data_ag <= fim_semana:
                        ag_recebidos_semana += 1

    # --- Fechamentos e Faturamento ---
    fech_semana = 0
    fech_mes = 0
    fat_semana = 0.0
    fat_mes = 0.0

    if not dados_vd.empty and COL_SALE_DATE in dados_vd.columns and COL_SALE_CLOSER in dados_vd.columns:
        for _, row in dados_vd.iterrows():
            if not match_nome(row.get(COL_SALE_CLOSER, ''), aliases):
                continue

            data_fech = row.get(COL_SALE_DATE)
            if pd.isna(data_fech):
                continue

            if isinstance(data_fech, str):
                try:
                    data_fech = pd.to_datetime(data_fech, dayfirst=True)
                except:
                    continue

            montante = _parse_amount(row.get(COL_SALE_AMOUNT, 0))

            if data_fech.month == mes_atual and data_fech.year == ano_atual:
                fech_mes += 1
                fat_mes += montante
                if inicio_semana <= data_fech <= fim_semana:
                    fech_semana += 1
                    fat_semana += montante

    # Conversão
    conversao_semana = (fech_semana / ag_recebidos_semana) if ag_recebidos_semana > 0 else 0
    conversao_mes = (fech_mes / ag_recebidos_mes) if ag_recebidos_mes > 0 else 0

    return {
        'ag_recebidos_semana': ag_recebidos_semana,
        'ag_recebidos_mes': ag_recebidos_mes,
        'fech_semana': fech_semana,
        'fech_mes': fech_mes,
        'fat_semana': fat_semana,
        'fat_mes': fat_mes,
        'conversao_semana': conversao_semana,
        'conversao_mes': conversao_mes,
    }


def _parse_amount(value) -> float:
    """Parse currency amount from various formats."""
    if pd.isna(value):
        return 0.0
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value)
    s = s.replace('R$', '').replace(' ', '')
    s = s.replace('.', '').replace(',', '.')
    try:
        return float(s)
    except ValueError:
        return 0.0


# ===================== MONTAGEM DE MENSAGENS ================

def montar_mensagem_sdr(
    nome: str,
    m: dict,
    meta_semanal: dict,
    meta_mensal: dict,
    semana_atual: int,
    semanas_uteis: int,
    inicio: datetime,
    fim: datetime,
) -> str:
    """Build the weekly report message for an SDR."""
    first_name = nome.split(' ')[0]

    # Weekly achievement %
    pct_ag_semana = (m['ag_semana'] / meta_semanal['agendamentos'] * 100) if meta_semanal['agendamentos'] > 0 else 0
    pct_fech_semana = (m['fech_semana'] / meta_semanal['fechamentos'] * 100) if meta_semanal['fechamentos'] > 0 else 0
    pct_fat_semana = (m['fat_semana'] / meta_semanal['faturamento'] * 100) if meta_semanal['faturamento'] > 0 else 0

    # Monthly achievement %
    pct_ag_mes = (m['ag_mes'] / meta_mensal['agendamentos'] * 100) if meta_mensal['agendamentos'] > 0 else 0
    pct_fech_mes = (m['fech_mes'] / meta_mensal['fechamentos'] * 100) if meta_mensal['fechamentos'] > 0 else 0
    pct_fat_mes = (m['fat_mes'] / meta_mensal['faturamento'] * 100) if meta_mensal['faturamento'] > 0 else 0

    # Overall week status
    media_pct = (pct_ag_semana + pct_fech_semana + pct_fat_semana) / 3
    status = get_status_semana(media_pct)

    # Gap to monthly goal
    gap_ag = meta_mensal['agendamentos'] - m['ag_mes']
    gap_fech = meta_mensal['fechamentos'] - m['fech_mes']
    gap_fat = meta_mensal['faturamento'] - m['fat_mes']
    semanas_restantes = semanas_uteis - semana_atual

    msg = f"{status['emoji']} *Relatório Semanal - {first_name}* (SDR)\n"
    msg += f"📅 Semana {semana_atual}/{semanas_uteis} | {format_date(inicio)} a {format_date(fim)}\n\n"

    msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
    msg += "📊 *RESULTADO DA SEMANA*\n"
    msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

    msg += f"📅 *Agendamentos:* {m['ag_semana']} / {int(round(meta_semanal['agendamentos']))} esperados {get_indicator(pct_ag_semana)}\n"
    msg += f"🤝 *Fechamentos:* {m['fech_semana']} / {int(round(meta_semanal['fechamentos']))} esperados {get_indicator(pct_fech_semana)}\n"
    msg += f"💰 *Faturamento:* R$ {format_money(m['fat_semana'])} / R$ {format_money(meta_semanal['faturamento'])} esperados {get_indicator(pct_fat_semana)}\n\n"

    msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
    msg += "📈 *ACUMULADO DO MÊS*\n"
    msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

    msg += f"📅 Agendamentos: *{m['ag_mes']}* / {meta_mensal['agendamentos']} ({pct_ag_mes:.0f}%) {get_progress_bar(pct_ag_mes)}\n"
    msg += f"🤝 Fechamentos: *{m['fech_mes']}* / {meta_mensal['fechamentos']} ({pct_fech_mes:.0f}%) {get_progress_bar(pct_fech_mes)}\n"
    msg += f"💰 Faturamento: *R$ {format_money(m['fat_mes'])}* / R$ {format_money(meta_mensal['faturamento'])} ({pct_fat_mes:.0f}%) {get_progress_bar(pct_fat_mes)}\n\n"

    # Product Mix (only show if there are mix goals)
    if meta_mensal.get('mix_pro', 0) > 0 or meta_mensal.get('mix_starter', 0) > 0:
        msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
        msg += "🎯 *MIX DE PRODUTOS* (acumulado)\n"
        msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

        mix_pro_meta = meta_mensal.get('mix_pro', 0)
        mix_starter_meta = meta_mensal.get('mix_starter', 0)
        mix_atm_meta = meta_mensal.get('mix_atm', 0)

        pro_indicator = '✅' if m['mix_pro'] >= mix_pro_meta else get_indicator(m['mix_pro'] / mix_pro_meta * 100 if mix_pro_meta > 0 else 0)
        msg += f"🟣 PRO: *{m['mix_pro']}* / {mix_pro_meta} {pro_indicator}\n"

        starter_indicator = '✅' if m['mix_starter'] <= mix_starter_meta else '⚠️ acima do alvo'
        msg += f"🔵 Starter: *{m['mix_starter']}* / {mix_starter_meta} {starter_indicator}\n"

        if mix_atm_meta > 0:
            msg += f"🟢 AUR: *{m['mix_atm']}* / {mix_atm_meta}\n"
        msg += "\n"

    if semanas_restantes > 0:
        msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
        msg += f"🎯 *RITMO NECESSÁRIO* ({semanas_restantes} semana{'s' if semanas_restantes > 1 else ''} restante{'s' if semanas_restantes > 1 else ''})\n"
        msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

        if gap_ag > 0:
            msg += f"📅 Agendamentos: {int(round(gap_ag / semanas_restantes))}/semana para bater a meta\n"
        if gap_fech > 0:
            msg += f"🤝 Fechamentos: {int(round(gap_fech / semanas_restantes))}/semana para bater a meta\n"
        if gap_fat > 0:
            msg += f"💰 Faturamento: R$ {format_money(gap_fat / semanas_restantes)}/semana para bater a meta\n"
        if gap_ag <= 0 and gap_fech <= 0 and gap_fat <= 0:
            msg += "🏆 Todas as metas já foram batidas! Mira na Super Meta! 🚀\n"
        msg += "\n"

    # Motivational phrases and suggestions
    msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
    msg += status['status_texto'] + '\n'

    sugestoes = gerar_sugestoes_sdr(m, meta_semanal, meta_mensal, pct_ag_semana, pct_fech_semana, pct_fat_semana)
    if sugestoes:
        msg += "\n💡 *Sugestões para a próxima semana:*\n"
        for s in sugestoes:
            msg += f"• {s}\n"

    return msg


def montar_mensagem_closer(
    nome: str,
    m: dict,
    meta_semanal: dict,
    meta_mensal: dict,
    semana_atual: int,
    semanas_uteis: int,
    inicio: datetime,
    fim: datetime,
) -> str:
    """Build the weekly report message for a Closer."""
    first_name = nome.split(' ')[0]

    # Weekly achievement %
    pct_fech_semana = (m['fech_semana'] / meta_semanal['fechamentos'] * 100) if meta_semanal['fechamentos'] > 0 else 0
    pct_fat_semana = (m['fat_semana'] / meta_semanal['faturamento'] * 100) if meta_semanal['faturamento'] > 0 else 0

    # Monthly achievement %
    pct_fech_mes = (m['fech_mes'] / meta_mensal['fechamentos'] * 100) if meta_mensal['fechamentos'] > 0 else 0
    pct_fat_mes = (m['fat_mes'] / meta_mensal['faturamento'] * 100) if meta_mensal['faturamento'] > 0 else 0

    media_pct = (pct_fech_semana + pct_fat_semana) / 2
    status = get_status_semana(media_pct)

    # Gap
    gap_fech = meta_mensal['fechamentos'] - m['fech_mes']
    gap_fat = meta_mensal['faturamento'] - m['fat_mes']
    semanas_restantes = semanas_uteis - semana_atual

    # Conversion
    conv_semana_fmt = f"{m['conversao_semana'] * 100:.1f}"
    conv_mes_fmt = f"{m['conversao_mes'] * 100:.1f}"
    conv_min_fmt = f"{meta_mensal['conversao_min'] * 100:.0f}"
    conv_ok = m['conversao_mes'] >= meta_mensal['conversao_min']

    msg = f"{status['emoji']} *Relatório Semanal - {first_name}* (Closer)\n"
    msg += f"📅 Semana {semana_atual}/{semanas_uteis} | {format_date(inicio)} a {format_date(fim)}\n\n"

    msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
    msg += "📊 *RESULTADO DA SEMANA*\n"
    msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

    msg += f"🤝 *Fechamentos:* {m['fech_semana']} / {int(round(meta_semanal['fechamentos']))} esperados {get_indicator(pct_fech_semana)}\n"
    msg += f"💰 *Faturamento:* R$ {format_money(m['fat_semana'])} / R$ {format_money(meta_semanal['faturamento'])} esperados {get_indicator(pct_fat_semana)}\n"
    conv_week_indicator = '✅' if m['conversao_semana'] >= meta_mensal['conversao_min'] else '⚠️'
    msg += f"🔄 *Conversão semana:* {conv_semana_fmt}% (mín: {conv_min_fmt}%) {conv_week_indicator}\n"
    msg += f"📥 *Agend. recebidos:* {m['ag_recebidos_semana']}\n\n"

    msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
    msg += "📈 *ACUMULADO DO MÊS*\n"
    msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

    msg += f"🤝 Fechamentos: *{m['fech_mes']}* / {meta_mensal['fechamentos']} ({pct_fech_mes:.0f}%) {get_progress_bar(pct_fech_mes)}\n"
    msg += f"💰 Faturamento: *R$ {format_money(m['fat_mes'])}* / R$ {format_money(meta_mensal['faturamento'])} ({pct_fat_mes:.0f}%) {get_progress_bar(pct_fat_mes)}\n"
    conv_month_indicator = '✅' if conv_ok else '🚨'
    msg += f"🔄 Conversão: *{conv_mes_fmt}%* | Mínima: {conv_min_fmt}% {conv_month_indicator}\n"
    msg += f"📥 Agend. recebidos: *{m['ag_recebidos_mes']}*\n\n"

    if semanas_restantes > 0:
        msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
        msg += f"🎯 *RITMO NECESSÁRIO* ({semanas_restantes} semana{'s' if semanas_restantes > 1 else ''} restante{'s' if semanas_restantes > 1 else ''})\n"
        msg += "━━━━━━━━━━━━━━━━━━━━━━\n\n"

        if gap_fech > 0:
            msg += f"🤝 Fechamentos: {int(round(gap_fech / semanas_restantes))}/semana\n"
        if gap_fat > 0:
            msg += f"💰 Faturamento: R$ {format_money(gap_fat / semanas_restantes)}/semana\n"
        if not conv_ok:
            msg += f"🔄 Conversão precisa subir de {conv_mes_fmt}% para {conv_min_fmt}%\n"
        if gap_fech <= 0 and gap_fat <= 0 and conv_ok:
            msg += "🏆 Todas as metas batidas! Bora pra Super Meta! 🚀\n"
        msg += "\n"

    # Motivational phrases and suggestions
    msg += "━━━━━━━━━━━━━━━━━━━━━━\n"
    msg += status['status_texto'] + '\n'

    sugestoes = gerar_sugestoes_closer(m, meta_semanal, meta_mensal)
    if sugestoes:
        msg += "\n💡 *Sugestões para a próxima semana:*\n"
        for s in sugestoes:
            msg += f"• {s}\n"

    return msg


# ===================== SUGESTÕES BASEADAS EM REGRAS =========

def gerar_sugestoes_sdr(
    m: dict,
    meta_semanal: dict,
    meta_mensal: dict,
    pct_ag: float,
    pct_fech: float,
    pct_fat: float,
) -> list[str]:
    """Generate rule-based suggestions for SDRs."""
    sugestoes = []

    # Low appointments
    if pct_ag < 80:
        sugestoes.append('Agendamentos abaixo do esperado. Revise a abordagem inicial e aumente o volume de contatos diários.')

    # Many appointments but few closings (lead quality)
    if m['ag_semana'] > 0 and m['fech_semana'] == 0:
        sugestoes.append('Nenhum fechamento esta semana. Foque na qualificação: mande o lead mais preparado pro closer.')
    elif pct_ag >= 80 and pct_fech < 50:
        sugestoes.append('Bom volume de agendamentos, mas fechamentos baixos. Revise a qualificação dos leads — estão chegando prontos pro closer?')

    # Product mix: too much Starter, too few PRO
    mix_pro_meta = meta_mensal.get('mix_pro', 0)
    if mix_pro_meta > 0 and m['mix_pro'] < m['mix_starter'] and m['fech_mes'] > 3:
        sugestoes.append('Mix desequilibrado: mais Starter que PRO. Foque em forçar PRO nas próximas qualificações — leads com maior faturamento e tempo de atuação têm mais fit.')

    # PRO below target
    if mix_pro_meta > 0 and m['fech_mes'] > 0:
        pct_pro_esperado = mix_pro_meta / meta_mensal['fechamentos']
        pct_pro_real = m['mix_pro'] / m['fech_mes']
        if pct_pro_real < pct_pro_esperado * 0.7:
            sugestoes.append('Proporção de PRO abaixo do alvo. Redobre a atenção no perfil do lead — quem fatura acima de R$ 20k/mês tem potencial PRO.')

    # Low revenue per closing (average ticket)
    if m['fech_semana'] > 0:
        ticket_medio = m['fat_semana'] / m['fech_semana']
        if ticket_medio < 25000:
            sugestoes.append('Ticket médio abaixo de R$ 25k. Tente direcionar mais vendas PRO pra subir o faturamento.')

    # Monthly pace
    pct_mes_esperado = (m['ag_mes'] / meta_mensal['agendamentos'] * 100) if meta_mensal['agendamentos'] > 0 else 0
    if pct_mes_esperado < 40 and m['ag_mes'] > 0:
        sugestoes.append('Ritmo mensal abaixo de 40%. Hora de acelerar pra não ficar pesado no final do mês.')

    if not sugestoes and pct_ag >= 100 and pct_fech >= 100:
        sugestoes.append('Excelente semana! Mantenha esse ritmo e mire na Super Meta 🚀')

    return sugestoes


def gerar_sugestoes_closer(m: dict, meta_semanal: dict, meta_mensal: dict) -> list[str]:
    """Generate rule-based suggestions for Closers."""
    sugestoes = []

    # Critical conversion
    if m['conversao_mes'] < meta_mensal['conversao_min'] and m['ag_recebidos_mes'] > 0:
        diff = (meta_mensal['conversao_min'] - m['conversao_mes']) * 100
        sugestoes.append(f'Conversão {diff:.0f}pp abaixo do mínimo. Revise o script de vendas e trabalhe as objeções mais frequentes.')

    # Very low weekly conversion
    if m['conversao_semana'] < 0.40 and m['ag_recebidos_semana'] >= 3:
        sugestoes.append('Conversão semanal abaixo de 40%. Analise os leads perdidos: era perfil, objeção de preço ou timing?')

    # No closings this week
    if m['fech_semana'] == 0 and m['ag_recebidos_semana'] > 0:
        sugestoes.append('Nenhum fechamento esta semana. Revise o follow-up — tem leads quentes aguardando retorno?')

    # Low revenue but OK closings (low average ticket)
    if m['fech_mes'] > 0:
        ticket_medio = m['fat_mes'] / m['fech_mes']
        if ticket_medio < 25000:
            sugestoes.append('Ticket médio abaixo de R$ 25k. Explore upsell para PRO nas próximas reuniões.')

    # Few appointments received
    if m['ag_recebidos_semana'] < 3:
        sugestoes.append('Poucos agendamentos recebidos. Alinhe com os SDRs para garantir volume de leads qualificados.')

    if not sugestoes and m['conversao_mes'] >= meta_mensal['conversao_min']:
        sugestoes.append('Ótimo desempenho! Conversão e faturamento em dia. Continue nesse ritmo! 🔥')

    return sugestoes


# ===================== ORQUESTRAÇÃO ==========================

def process_weekly_reports(
    dados_ag: pd.DataFrame,
    dados_vd: pd.DataFrame,
) -> list[dict]:
    """Process all weekly reports and return list of (slack_id, message) tuples.

    Returns:
        List of dicts with 'slack_id', 'nome', 'role', and 'message' keys.
    """
    hoje = datetime.now()
    mes_atual = hoje.month
    ano_atual = hoje.year

    semanas_uteis = calcular_semanas_uteis(ano_atual, mes_atual)
    semana_atual = get_semana_atual_do_mes(hoje)
    inicio, fim = get_periodo_semana(hoje)

    logger.info(
        "📅 Mês: %d/%d | Semanas úteis: %d | Semana atual: %d",
        mes_atual, ano_atual, semanas_uteis, semana_atual
    )
    logger.info("📆 Período: %s a %s", format_date(inicio), format_date(fim))

    reports = []

    # Process SDRs
    for nome, info in SDRS.items():
        try:
            meta_mensal = METAS_SDR.get(nome)
            if not meta_mensal:
                logger.warning("⚠️ Meta não encontrada para SDR: %s", nome)
                continue

            metricas = calcular_metricas_sdr(
                nome, info, dados_ag, dados_vd,
                inicio, fim, mes_atual, ano_atual
            )
            meta_semanal = calcular_meta_semanal_sdr(meta_mensal, semanas_uteis)
            mensagem = montar_mensagem_sdr(
                nome, metricas, meta_semanal, meta_mensal,
                semana_atual, semanas_uteis, inicio, fim
            )

            reports.append({
                'slack_id': info['slack_id'],
                'nome': nome,
                'role': 'SDR',
                'message': mensagem,
            })
            logger.info("✅ SDR %s - processado", nome)

        except Exception as e:
            logger.error("❌ Erro ao processar SDR %s: %s", nome, str(e))

    # Process Closers
    for nome, info in CLOSERS.items():
        try:
            meta_mensal = METAS_CLOSER.get(nome)
            if not meta_mensal:
                logger.warning("⚠️ Meta não encontrada para Closer: %s", nome)
                continue

            metricas = calcular_metricas_closer(
                nome, info, dados_ag, dados_vd,
                inicio, fim, mes_atual, ano_atual
            )
            meta_semanal = calcular_meta_semanal_closer(meta_mensal, semanas_uteis)
            mensagem = montar_mensagem_closer(
                nome, metricas, meta_semanal, meta_mensal,
                semana_atual, semanas_uteis, inicio, fim
            )

            reports.append({
                'slack_id': info['slack_id'],
                'nome': nome,
                'role': 'Closer',
                'message': mensagem,
            })
            logger.info("✅ Closer %s - processado", nome)

        except Exception as e:
            logger.error("❌ Erro ao processar Closer %s: %s", nome, str(e))

    return reports
