"""Relatório parcial 13h: leads recebidos hoje + atendimentos do dia.

Mesmo formato do abordagem_report.py, mas olha para o dia CORRENTE
em vez de ontem. Serve como checkpoint do meio do dia.

Roda via GitHub Actions cron às 13h BRT (16h UTC).
"""

import os
import sys

# Reutiliza toda a lógica do abordagem_report
sys.path.insert(0, os.path.dirname(__file__))

from abordagem_report import (
    _get_zoho, _filtrar, _fetch_deals_range, _enriquecer,
    _build_message, _parse_date_brt,
    BRT, SDRS, logger,
)
from datetime import datetime, timedelta
import requests
import logging

logging.basicConfig(level=logging.INFO)


def generate_and_send_hoje() -> str:
    zoho = _get_zoho()
    agora = datetime.now(BRT)
    hoje = agora.date()

    # Não rodar em fim de semana
    if hoje.weekday() >= 5:
        return "Fim de semana — relatório não enviado."

    # Aging: últimos 7 dias úteis
    aging_start = hoje - timedelta(days=9)

    logger.info("Relatório parcial: %s (aging desde %s)", hoje, aging_start)

    # 1. Buscar deals do período (aging_start até hoje)
    all_deals = _filtrar(_fetch_deals_range(zoho, aging_start.isoformat(), hoje.isoformat()))
    logger.info("  %d deals encontrados", len(all_deals))

    if not all_deals:
        return f"Nenhum deal encontrado no período."

    # 2. Enriquecer com Umbler
    logger.info("Verificando abordagem no Umbler (%d deals)...", len(all_deals))
    _enriquecer(all_deals)

    # 3. Separar
    criados = []
    atendidos = []
    aging_deals = []

    for d in all_deals:
        dt_criado = _parse_date_brt(d.get("Created_Time"))
        if not dt_criado:
            continue

        if dt_criado.weekday() < 5:
            aging_deals.append(d)

        if dt_criado == hoje:
            criados.append(d)
        elif d["_abordagem_date"] == hoje:
            atendidos.append(d)

    logger.info("  Criados hoje: %d | Atendidos hoje: %d | Aging: %d",
                len(criados), len(atendidos), len(aging_deals))

    # 4. Montar mensagem com label "parcial"
    message = _build_message(criados, atendidos, aging_deals, hoje, aging_start)
    # Adicionar indicador de parcial no topo
    hora = agora.strftime("%H:%M")
    message = message.replace(
        f"*Relatório Diário — {hoje.strftime('%d/%m/%Y')}*",
        f":clock1: *Relatório Parcial — {hoje.strftime('%d/%m/%Y')} (até {hora})*",
    )

    # 5. Enviar Slack
    webhook_url = (
        os.environ.get("PIPELINE_REPORT_WEBHOOK_URL")
        or os.environ.get("SLACK_WEBHOOK_URL")
    )
    if not webhook_url:
        raise RuntimeError("SLACK_WEBHOOK_URL não configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Relatório parcial enviado.")
    return message


if __name__ == "__main__":
    print(generate_and_send_hoje())
