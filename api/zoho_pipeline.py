"""Zoho Pipeline — unified endpoint with cluster routing.

Query params:
  cluster: overview | opportunities | leads (default: overview)
  year, month
"""

import json
import logging
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs
from collections import defaultdict

from api.services.zoho_pipeline_service import (
    fetch_pipeline_month, normalize_deal, _parse_dt, ALL_STAGES,
)

logger = logging.getLogger(__name__)

NEGOTIATION_STAGES = {"Em negociação", "Sinal/Entrada"}
EARLY_STAGES = ["Novo Deal", "Pré-qualificação", "Aguardando contato", "Abordagem", "Conexão"]
STALE_THRESHOLD_HOURS = 48


def _now_brt():
    return datetime.utcnow() - timedelta(hours=3)


def _compute_overview(deals):
    total = len(deals)
    if not total:
        return {"available": False, "reason": "no_deals"}

    stage_counts = defaultdict(int)
    for d in deals:
        stage_counts[d["stage"]] += 1

    # Show stages in preferred order, then any unknown stages at the end
    known = set(ALL_STAGES)
    stages = [{"stage": s, "count": stage_counts.get(s, 0), "pct": round(stage_counts.get(s, 0) / total * 100, 1)}
              for s in ALL_STAGES if stage_counts.get(s, 0) > 0]
    for s, c in sorted(stage_counts.items(), key=lambda x: -x[1]):
        if s not in known and c > 0:
            stages.append({"stage": s, "count": c, "pct": round(c / total * 100, 1)})

    sdr_map = defaultdict(lambda: defaultdict(int))
    closer_map = defaultdict(lambda: defaultdict(int))
    for d in deals:
        sdr_map[d["sdr"] or "Sem SDR"][d["stage"]] += 1
        sdr_map[d["sdr"] or "Sem SDR"]["_total"] += 1
        closer_map[d["closer"] or "Sem Closer"][d["stage"]] += 1
        closer_map[d["closer"] or "Sem Closer"]["_total"] += 1

    by_sdr = [{"name": n, "count": s.pop("_total"), "stages": dict(s)} for n, s in sorted(sdr_map.items(), key=lambda x: -x[1]["_total"])]
    by_closer = [{"name": n, "count": s.pop("_total"), "stages": dict(s)} for n, s in sorted(closer_map.items(), key=lambda x: -x[1]["_total"])]

    compareceu = sum(1 for d in deals if d["stage"] in ("Compareceu", "Em negociação", "Ganho", "Sinal/Entrada"))
    nao_comp = sum(1 for d in deals if d["stage"] == "Não compareceu")
    total_sess = compareceu + nao_comp
    taxa = round(compareceu / total_sess * 100, 1) if total_sess > 0 else 0

    now = _now_brt()
    upcoming = []
    for d in deals:
        if d["stage"] == "Reunião Agendada" and d["hora_reuniao"]:
            hr = _parse_dt(d["hora_reuniao"])
            if hr and hr > now:
                upcoming.append({"deal_name": d["deal_name"], "hora_reuniao": d["hora_reuniao"], "closer": d["closer"], "sdr": d["sdr"]})
    upcoming.sort(key=lambda x: x["hora_reuniao"])

    fat_ganho = sum(d["amount"] for d in deals if d["stage"] == "Ganho")

    score_map = defaultdict(int)
    for d in deals:
        score_map[d["score_lead_mkt"] or "Sem Score"] += 1
    score_dist = [{"score": k, "count": v, "pct": round(v / total * 100, 1)} for k, v in sorted(score_map.items(), key=lambda x: -x[1])]

    return {
        "available": True, "total_deals": total, "stages": stages,
        "by_sdr": by_sdr, "by_closer": by_closer,
        "sessions": {"total": total_sess, "compareceu": compareceu, "nao_compareceu": nao_comp, "taxa_comparecimento": taxa, "upcoming": upcoming[:20]},
        "faturamento_ganho": round(fat_ganho, 2), "score_distribution": score_dist,
    }


def _compute_opportunities(deals):
    active = sorted([d for d in deals if d["stage"] in NEGOTIATION_STAGES], key=lambda x: -x["amount"])
    if not active:
        return {"available": True, "total_pipeline_value": 0, "count": 0, "deals": [], "by_closer": [], "avg_days_in_negotiation": 0}

    total_val = sum(d["amount"] for d in active)
    avg_d = round(sum(d["days_in_stage"] for d in active) / len(active), 1)

    cm = {}
    for d in active:
        c = d["closer"] or "Sem Closer"
        if c not in cm:
            cm[c] = {"count": 0, "total_amount": 0}
        cm[c]["count"] += 1
        cm[c]["total_amount"] += d["amount"]

    by_closer = [{"name": k, "count": v["count"], "total_amount": round(v["total_amount"], 2)} for k, v in sorted(cm.items(), key=lambda x: -x[1]["total_amount"])]

    return {"available": True, "total_pipeline_value": round(total_val, 2), "count": len(active), "deals": active[:50], "by_closer": by_closer, "avg_days_in_negotiation": avg_d}


def _compute_leads(deals):
    early = [d for d in deals if d["stage"] in EARLY_STAGES]
    if not early:
        return {"available": True, "total_waiting": 0, "queues": [], "by_sdr": [], "score_distribution": [], "stale_leads": [], "stale_count": 0}

    queues = []
    for stage in EARLY_STAGES:
        sd = [d for d in early if d["stage"] == stage]
        avg_w = round(sum(d["days_in_stage"] for d in sd) / len(sd), 1) if sd else 0
        queues.append({"stage": stage, "count": len(sd), "avg_days_waiting": avg_w, "deals": sorted(sd, key=lambda x: -x["days_in_stage"])[:20]})

    sdr_map = defaultdict(lambda: {s: 0 for s in EARLY_STAGES})
    for d in early:
        sdr_map[d["sdr"] or "Sem SDR"][d["stage"]] += 1

    by_sdr = [{"name": n, "total": sum(s.values()),
               "novo_deal": s.get("Novo Deal", 0),
               "pre_qual": s.get("Pré-qualificação", 0) + s.get("Aguardando contato", 0),
               "abordagem": s.get("Abordagem", 0),
               "conexao": s.get("Conexão", 0),
              } for n, s in sorted(sdr_map.items(), key=lambda x: -sum(x[1].values()))]

    total_early = len(early)
    sc_map = defaultdict(int)
    for d in early:
        sc_map[d["score_lead_mkt"] or "Sem Score"] += 1
    score_dist = [{"score": k, "count": v, "pct": round(v / total_early * 100, 1)} for k, v in sorted(sc_map.items(), key=lambda x: -x[1])]

    stale = sorted([d for d in early if d["days_in_stage"] * 24 > STALE_THRESHOLD_HOURS], key=lambda x: -x["days_in_stage"])

    return {"available": True, "total_waiting": total_early, "queues": queues, "by_sdr": by_sdr,
            "score_distribution": score_dist, "stale_leads": stale[:30], "stale_count": len(stale)}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            qs = parse_qs(urlparse(self.path).query)
            now = _now_brt()
            year = int(qs.get("year", [now.year])[0])
            month = int(qs.get("month", [now.month])[0])
            cluster = qs.get("cluster", ["overview"])[0]

            raw = fetch_pipeline_month(year, month)
            deals = [normalize_deal(d) for d in raw]

            if cluster == "opportunities":
                data = _compute_opportunities(deals)
            elif cluster == "leads":
                data = _compute_leads(deals)
            else:
                data = _compute_overview(deals)

            data["cluster"] = cluster
            data["period"] = f"{year}-{month:02d}"
            data["last_updated"] = now.strftime("%d/%m %H:%M")

            body = json.dumps(data, ensure_ascii=False, default=str).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "s-maxage=300, stale-while-revalidate=600")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)
        except Exception as e:
            logger.exception("zoho_pipeline error")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Erro ao processar pipeline Zoho"}).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
