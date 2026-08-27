"""Relatório de fechamento 21h: consolidado final do dia.

Mesmo formato, mas com label de fechamento. Olha o dia corrente
como snapshot final do expediente.

Roda via GitHub Actions cron às 21h BRT (00h UTC dia seguinte).
"""

import os
import sys

sys.path.insert(0, os.path.dirname(__file__))

from abordagem_report import (
    _get_zoho, _filtrar, _fetch_deals_range, _enriquecer,
    _build_message, _parse_date_brt,
    BRT, logger,
)
from datetime import datetime, timedelta
import requests
import logging

logging.basicConfig(level=logging.INFO)


def generate_and_send_fechamento() -> str:
    zoho = _get_zoho()
    agora = datetime.now(BRT)
    hoje = agora.date()

    # Como roda 00:00 UTC (21h BRT do dia anterior), o "hoje" em BRT é ontem UTC
    # Mas datetime.now(BRT) já resolve isso corretamente

    if hoje.weekday() >= 5:
        return "Fim de semana — relatório não enviado."

    aging_start = hoje - timedelta(days=9)

    logger.info("Fechamento do dia: %s (aging desde %s)", hoje, aging_start)

    all_deals = _filtrar(_fetch_deals_range(zoho, aging_start.isoformat(), hoje.isoformat()))
    logger.info("  %d deals encontrados", len(all_deals))

    if not all_deals:
        return f"Nenhum deal encontrado no período."

    logger.info("Verificando abordagem no Umbler (%d deals)...", len(all_deals))
    _enriquecer(all_deals)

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

    logger.info("  Criados: %d | Atendidos: %d | Aging: %d",
                len(criados), len(atendidos), len(aging_deals))

    message = _build_message(criados, atendidos, aging_deals, hoje, aging_start)
    message = message.replace(
        f"*Relatório Diário — {hoje.strftime('%d/%m/%Y')}*",
        f":moon: *Fechamento do Dia — {hoje.strftime('%d/%m/%Y')}*",
    )

    webhook_url = (
        os.environ.get("PIPELINE_REPORT_WEBHOOK_URL")
        or os.environ.get("SLACK_WEBHOOK_URL")
    )
    if not webhook_url:
        raise RuntimeError("SLACK_WEBHOOK_URL não configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Fechamento enviado.")
    return message


if __name__ == "__main__":
    print(generate_and_send_fechamento())
