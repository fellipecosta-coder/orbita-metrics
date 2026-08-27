"""Pipeline Report Service — builds and sends a daily Slack snapshot of the
commercial pipeline stages (Pipeline - Comercial, March 2026+).
"""

import os
import time
import logging
from datetime import datetime, date

import requests

logger = logging.getLogger(__name__)

# -----------------------------------------------------------------
# Config
# -----------------------------------------------------------------
PIPELINE_ALVO = "Pipeline - Comercial"
CREATED_FROM  = "2026-03-01T00:00:00-03:00"
FIELDS        = "id,Stage,Pipeline,Amount,Executiva_de_Vendas,Owner"

# Ordem preferencial de exibição (estágios conhecidos primeiro)
STAGES_PREFERRED_ORDER = [
    "Novo Deal",
    "Abordagem",
    "Conexão",
    "Aquecimento",
    "Pré-qualificação",
    "Novo Lead",
    "Em Prospecção",
    "Contato Realizado",
    "Qualificado",
    "Reunião Agendada",
    "Compareceu",
    "Não compareceu",
    "Em negociação",
    "Sinal/Entrada",
    "Assinatura",
    "Ganho",
    "Perdido",
    "Perdido - SDR",
]

STAGE_EMOJI = {
    "Novo Deal":          "🆕",
    "Abordagem":          "📲",
    "Conexão":            "🤝",
    "Aquecimento":        "🔥",
    "Pré-qualificação":   "🔍",
    "Novo Lead":          "🆕",
    "Em Prospecção":      "🔍",
    "Contato Realizado":  "📞",
    "Qualificado":        "⭐",
    "Reunião Agendada":   "📅",
    "Compareceu":         "✅",
    "Não compareceu":     "❌",
    "Em negociação":      "💬",
    "Sinal/Entrada":      "💰",
    "Assinatura":         "📝",
    "Ganho":              "🏆",
    "Perdido":            "🚫",
    "Perdido - SDR":      "🚫",
}

_MESES_PT = {
    1: "Janeiro", 2: "Fevereiro", 3: "Março", 4: "Abril",
    5: "Maio", 6: "Junho", 7: "Julho", 8: "Agosto",
    9: "Setembro", 10: "Outubro", 11: "Novembro", 12: "Dezembro",
}


# -----------------------------------------------------------------
# Zoho fetch
# -----------------------------------------------------------------

def _get_all_stages(zoho) -> list[str]:
    """Fetches all Stage picklist values from Zoho Deals metadata."""
    try:
        resp = requests.get(
            f"{zoho._base_url}/settings/fields",
            headers=zoho._headers(),
            params={"module": "Deals"},
            timeout=20,
        )
        if not resp.text.strip():
            return STAGES_PREFERRED_ORDER
        for field in resp.json().get("fields", []):
            if field.get("api_name") == "Stage":
                return [item["display_value"] for item in field.get("pick_list_values", [])]
    except Exception as e:
        logger.warning("Não foi possível buscar estágios do Zoho: %s", e)
    return STAGES_PREFERRED_ORDER


def _sort_stages(stages: list[str]) -> list[str]:
    """Sorts stages: preferred order first, then alphabetically for unknowns."""
    order_map = {s: i for i, s in enumerate(STAGES_PREFERRED_ORDER)}
    known   = [s for s in STAGES_PREFERRED_ORDER if s in stages]
    unknown = sorted(s for s in stages if s not in order_map)
    return known + unknown


def _fetch_stage(zoho, stage: str) -> list[dict]:
    todos = []
    p = 1
    while True:
        try:
            params = {
                "criteria": (
                    f"((Stage:equals:{stage})"
                    f" and (Pipeline:equals:{PIPELINE_ALVO})"
                    f" and (Created_Time:greater_equal:{CREATED_FROM}))"
                ),
                "page": p,
                "per_page": 200,
                "fields": FIELDS,
            }
            resp = requests.get(
                f"{zoho._base_url}/Deals/search",
                headers=zoho._headers(),
                params=params,
                timeout=30,
            )
            if not resp.text.strip():
                break
            lote = resp.json().get("data", [])
        except Exception as e:
            if "NO_CONTENT" in str(e):
                break
            raise
        if not lote:
            break
        todos.extend(lote)
        if len(lote) < 200:
            break
        p += 1
        time.sleep(0.2)
    return todos


def fetch_pipeline(zoho) -> dict[str, list[dict]]:
    """Returns {stage: [deals]} for ALL stages in Pipeline - Comercial."""
    all_stages = _get_all_stages(zoho)
    sorted_stages = _sort_stages(all_stages)

    result = {}
    for stage in sorted_stages:
        deals = _fetch_stage(zoho, stage)
        result[stage] = deals
        logger.info("  %s: %d", stage, len(deals))
        time.sleep(0.15)
    return result


# -----------------------------------------------------------------
# Build report
# -----------------------------------------------------------------

def _closer_name(deal: dict) -> str:
    ev = deal.get("Executiva_de_Vendas")
    if isinstance(ev, dict) and ev.get("name"):
        return ev["name"]
    owner = deal.get("Owner")
    if isinstance(owner, dict):
        return owner.get("name", "")
    return ""


def _fmt_currency(val: float) -> str:
    if val >= 1_000_000:
        return f"R$ {val / 1_000_000:.1f}M"
    if val >= 1_000:
        return f"R$ {val / 1_000:.0f}k"
    return f"R$ {val:,.0f}"


def build_report(pipeline: dict[str, list[dict]]) -> str:
    hoje  = date.today().strftime("%d/%m/%Y")
    now   = datetime.now()
    mes_ref = f"{_MESES_PT[now.month]}/{now.year}"

    counts = {stage: len(deals) for stage, deals in pipeline.items()}
    total_leads = sum(counts.values())

    # Sessões realizadas
    compareceu     = counts.get("Compareceu", 0)
    nao_compareceu = counts.get("Não compareceu", 0)
    total_sessoes  = compareceu + nao_compareceu
    taxa_comp = (compareceu / total_sessoes * 100) if total_sessoes else 0

    # Pipeline quente
    pipeline_quente = sum(counts.get(s, 0) for s in ["Em negociação", "Sinal/Entrada", "Assinatura"])

    # Fechamentos
    ganhos   = pipeline.get("Ganho", [])
    perdidos = pipeline.get("Perdido", [])
    total_fechamentos = len(ganhos) + len(perdidos)
    taxa_fechamento = (len(ganhos) / total_fechamentos * 100) if total_fechamentos else 0

    faturamento = sum(float(d.get("Amount") or 0) for d in ganhos)

    # Ganhos por closer
    ganhos_por_closer: dict[str, int] = {}
    for d in ganhos:
        name = _closer_name(d) or "Sem closer"
        ganhos_por_closer[name] = ganhos_por_closer.get(name, 0) + 1

    # ----- Montar mensagem -----
    lines = [
        f"📊 *Relatório do Pipeline Comercial — {mes_ref}*",
        f"_Atualizado em {hoje}  ·  {total_leads} leads no total_",
        "",
        "━━━━━━━━━━━━━━━━━━━━━━━━",
        "*Funil completo*",
    ]

    for stage, n in counts.items():
        if n == 0:
            continue  # oculta estágios vazios
        emoji = STAGE_EMOJI.get(stage, "•")
        lines.append(f"{emoji}  *{stage}:* {n}")

    lines += [
        "",
        "━━━━━━━━━━━━━━━━━━━━━━━━",
        "*Resumo*",
        f"📅  Reuniões agendadas:  *{counts.get('Reunião Agendada', 0)}*",
        f"🎯  Sessões realizadas:  *{total_sessoes}*  _(comparecimento: {taxa_comp:.0f}%)_",
        f"🔥  Pipeline quente:     *{pipeline_quente}*  _(neg + sinal + assinatura)_",
        f"🏆  Ganhos:              *{len(ganhos)}*  ·  {_fmt_currency(faturamento)}",
        f"🚫  Perdidos:            *{len(perdidos)}*  ·  conv. sessão→ganho: {taxa_fechamento:.0f}%",
    ]

    if ganhos_por_closer:
        lines += ["", "━━━━━━━━━━━━━━━━━━━━━━━━", "*Ganhos por Closer*"]
        for closer, qtd in sorted(ganhos_por_closer.items(), key=lambda x: -x[1]):
            lines.append(f"👤  {closer}: *{qtd}*")

    return "\n".join(lines)


# -----------------------------------------------------------------
# Send to Slack
# -----------------------------------------------------------------

def send_pipeline_report(zoho) -> str:
    pipeline = fetch_pipeline(zoho)
    message  = build_report(pipeline)

    webhook_url = os.environ.get("PIPELINE_REPORT_WEBHOOK_URL") or os.environ.get("SLACK_WEBHOOK_URL")
    if not webhook_url:
        raise RuntimeError("Nenhuma PIPELINE_REPORT_WEBHOOK_URL ou SLACK_WEBHOOK_URL configurada.")

    resp = requests.post(webhook_url, json={"text": message}, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Slack retornou {resp.status_code}: {resp.text}")

    logger.info("Pipeline report enviado com sucesso.")
    return message
