"""Gera briefing diário JSON (Camada 5 PRD) e persiste em daily_briefings.

Roda em GitHub Actions cron às 06:00 BRT.

Estratégia robusta:
- Para cada métrica com `critical=true` e `discussion_cadence` contendo `diario`:
  - Tenta executar o sql_template
  - Se falhar (tabela faltando), registra status `partial` e segue
- Busca eventos das últimas 7 dias e próximos 7 dias
- OKRs do trimestre vigente (do markdown 2026q2.md — leitura direta)
- Upsert em daily_briefings (chave: data)

Dependencies:
    pip install psycopg2-binary pyyaml python-dotenv

CLI:
    python scripts/jobs/generate_daily_briefing.py            # hoje BRT
    python scripts/jobs/generate_daily_briefing.py 2026-05-10 # data específica
"""

from __future__ import annotations

import json
import logging
import os
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

try:
    import psycopg2
    from psycopg2.extras import Json, RealDictCursor
    import yaml
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError:
    print("pip install psycopg2-binary pyyaml python-dotenv", file=sys.stderr)
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
BRT = timezone(timedelta(hours=-3))
METRICAS_DIR = ROOT / "contexto" / "metricas"


def today_brt() -> date:
    return datetime.now(BRT).date()


def get_dsn() -> str:
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        raise RuntimeError("DATABASE_URL ausente no env")
    return dsn


def load_critical_daily_metrics() -> list[dict]:
    """Carrega métricas YAML com critical=true e cadência diária."""
    out = []
    for f in sorted(METRICAS_DIR.glob("*.yaml")):
        try:
            data = yaml.safe_load(f.read_text(encoding="utf-8"))
            if data.get("critical") and "diario" in (data.get("discussion_cadence") or []):
                out.append(data)
        except Exception as e:
            log.warning("YAML inválido %s: %s", f.name, e)
    return out


def safe_execute(conn, sql: str, *, label: str) -> tuple[bool, float | None]:
    """Executa SQL contra Postgres direto (não run_metric_sql).
    Retorna (sucesso, valor_numérico_se_unica_linha)."""
    try:
        with conn.cursor() as cur:
            cur.execute(sql)
            row = cur.fetchone()
            if not row:
                return True, None
            val = row[0]
            return True, float(val) if val is not None else None
    except Exception as e:
        log.info("  %-30s SKIP (%s)", label, str(e)[:80])
        conn.rollback()
        return False, None


def compute_metric_yesterday(conn, m: dict) -> dict:
    """Roda a métrica pra ontem (sem dimensões nem comparison).

    NÃO usamos run_metric_sql pra evitar layers — somos no Postgres direto.
    """
    yest = today_brt() - timedelta(days=1)
    baseline_start = yest - timedelta(days=29)

    sql_template = m["sql_template"]
    date_field = m["date_field"]

    # Substitui {{date_filter}} para ontem
    date_filter = f"AND {date_field} = '{yest.isoformat()}'"
    sql_yest = sql_template.replace("{{date_filter}}", date_filter).replace(
        "{{dimension_filters}}", ""
    )

    # Substitui para baseline 30d
    baseline_filter = (
        f"AND {date_field} >= '{baseline_start.isoformat()}' "
        f"AND {date_field} <= '{yest.isoformat()}'"
    )
    sql_baseline = sql_template.replace("{{date_filter}}", baseline_filter).replace(
        "{{dimension_filters}}", ""
    )

    ok_y, val_y = safe_execute(conn, sql_yest, label=m["metric"] + "_yest")
    ok_b, val_b = safe_execute(conn, sql_baseline, label=m["metric"] + "_30d")

    if not ok_y or val_y is None:
        return {"status": "no_data"}

    # Baseline é média (não soma) — divide pelo nº de dias
    baseline = (val_b / 30) if (ok_b and val_b is not None) else None

    delta_pct = None
    status = "ok"
    z_score = None
    if baseline is not None and baseline != 0:
        delta_pct = (val_y - baseline) / baseline
        # Heurística simples de anomalia: |delta_pct| > 0.5
        if abs(delta_pct) > 0.5:
            status = "anomalia_alta" if delta_pct > 0 else "anomalia_baixa"
            z_score = round(delta_pct / 0.2, 2)  # ~ z-score se std=20%

    return {
        "valor_ontem": val_y,
        "baseline_30d": baseline,
        "delta_pct": delta_pct,
        "status": status,
        **({"z_score": z_score} if z_score is not None else {}),
    }


def fetch_recent_events(conn, today: date) -> tuple[list[dict], list[dict]]:
    """Eventos últimos 7 dias e próximos 7 dias."""
    start_back = (today - timedelta(days=7)).isoformat()
    end_back = today.isoformat()
    start_fwd = today.isoformat()
    end_fwd = (today + timedelta(days=7)).isoformat()

    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT data_inicio, tipo, dominio, titulo, descricao,
                   metricas_afetadas, impacto_esperado
            FROM eventos_negocio
            WHERE data_inicio BETWEEN %s AND %s
            ORDER BY data_inicio DESC
            LIMIT 20
            """,
            (start_back, end_back),
        )
        recent = [dict(r) for r in cur.fetchall()]

        cur.execute(
            """
            SELECT data_inicio, tipo, dominio, titulo, descricao
            FROM eventos_negocio
            WHERE data_inicio BETWEEN %s AND %s
            ORDER BY data_inicio
            LIMIT 20
            """,
            (start_fwd, end_fwd),
        )
        upcoming = [dict(r) for r in cur.fetchall()]
    # Normaliza datas em ISO
    for evs in (recent, upcoming):
        for e in evs:
            if isinstance(e.get("data_inicio"), date):
                e["data_inicio"] = e["data_inicio"].isoformat()
    return recent, upcoming


def fetch_okrs() -> list[dict]:
    """Lê OKRs do markdown vigente (parsing leve)."""
    okr_files = list((ROOT / "contexto" / "business" / "okrs").glob("*.md"))
    # Filtra trimestre atual (qtd)
    today = today_brt()
    q = (today.month - 1) // 3 + 1
    pattern = f"{today.year}q{q}"
    current = [f for f in okr_files if pattern in f.name.lower()]
    if not current:
        return []
    text = current[0].read_text(encoding="utf-8")
    # Parsing super leve — extrai linhas "**Status atual" + título KR
    krs = []
    for block in text.split("\n### "):
        if "KR" not in block:
            continue
        first_line = block.split("\n")[0].strip()
        if not first_line.startswith("KR") and "KR" not in first_line[:10]:
            continue
        krs.append({"kr": first_line, "status": "tracking"})
    return krs[:10]


def build_briefing(conn, today: date) -> dict:
    metrics = load_critical_daily_metrics()
    log.info("Métricas críticas diárias: %d", len(metrics))

    metricas_diarias = {}
    anomalias = []
    failed_count = 0

    for m in metrics:
        log.info("Computing %s…", m["metric"])
        result = compute_metric_yesterday(conn, m)
        if result.get("status") == "no_data":
            failed_count += 1
            continue
        metricas_diarias[m["metric"]] = result
        if result.get("status", "").startswith("anomalia"):
            anomalias.append({
                "metrica": m["metric"],
                "severidade": "alta" if result.get("status") == "anomalia_alta" else "baixa",
                "valor": result["valor_ontem"],
                "baseline_30d": result["baseline_30d"],
                "delta_pct": result["delta_pct"],
                "z_score": result.get("z_score"),
                "playbook_sugerido": _playbook_for(m["metric"]),
            })

    recent, upcoming = fetch_recent_events(conn, today)
    okrs = fetch_okrs()

    # Status final
    if failed_count > 0 and failed_count == len(metrics):
        status = "failed"
    elif failed_count > 0:
        status = "partial"
    else:
        status = "ok"

    # ── Vitórias das últimas 24h: vendas acima do ticket médio ──────────────
    vitorias_24h: list[dict] = []
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT closer, produto, valor, tipo_venda
                FROM hub
                WHERE data_referencia_fechamento_date = %s
                  AND valor > (
                    SELECT PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY valor)
                    FROM hub
                    WHERE data_referencia_fechamento_date >= %s - INTERVAL '30 days'
                  )
                ORDER BY valor DESC
                LIMIT 5
            """, (today.isoformat(), today.isoformat()))
            for row in cur.fetchall():
                vitorias_24h.append({
                    "closer": row["closer"] or "—",
                    "produto": row["produto"] or "—",
                    "valor": float(row["valor"] or 0),
                    "tipo": row["tipo_venda"] or "—",
                })
    except Exception as e:
        log.warning("vitorias_24h: %s", e)

    # ── Forecasts resumo: próximos 7 dias ────────────────────────────────────
    forecasts_resumo: dict = {}
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            fim_7d = (today + timedelta(days=7)).isoformat()
            cur.execute("""
                SELECT metric,
                       SUM(point_estimate) AS total_7d,
                       SUM(lower_bound)    AS lower_7d,
                       SUM(upper_bound)    AS upper_7d
                FROM forecasts
                WHERE forecast_for_date BETWEEN %s AND %s
                  AND horizon_days = 7
                GROUP BY metric
            """, (today.isoformat(), fim_7d))
            for row in cur.fetchall():
                forecasts_resumo[row["metric"]] = {
                    "total_7d":  float(row["total_7d"]  or 0),
                    "lower_7d":  float(row["lower_7d"]  or 0),
                    "upper_7d":  float(row["upper_7d"]  or 0),
                }
    except Exception as e:
        log.warning("forecasts_resumo: %s", e)

    payload = {
        "data": today.isoformat(),
        "metricas_diarias": metricas_diarias,
        "anomalias": anomalias,
        "vitorias_24h": vitorias_24h,
        "pontos_atencao": [],
        "eventos_recentes_7d": recent,
        "eventos_proximos_7d": upcoming,
        "forecasts_resumo": forecasts_resumo,
        "okrs_status": okrs,
        "_meta": {"generated_at": datetime.now(BRT).isoformat(), "status": status},
    }
    return payload, status


def _playbook_for(metric: str) -> str | None:
    mapping = {
        "taxa_no_show": "spike_no_show",
        "taxa_conversao_agendamento_venda": "queda_conversao_sdr",
        "receita_total": "desvio_receita_meta",
        "receita_vendas_novas": "desvio_receita_meta",
        "pipeline_aberto": "queda_pipeline",
    }
    return mapping.get(metric)


def upsert_briefing(conn, target: date, payload: dict, status: str, duration_ms: int):
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO daily_briefings (data, payload, generated_at, generation_duration_ms, status)
            VALUES (%s, %s, NOW(), %s, %s)
            ON CONFLICT (data) DO UPDATE SET
              payload = EXCLUDED.payload,
              generated_at = NOW(),
              generation_duration_ms = EXCLUDED.generation_duration_ms,
              status = EXCLUDED.status
            """,
            (target.isoformat(), Json(payload), duration_ms, status),
        )
        conn.commit()
    log.info("✓ Briefing %s persistido (status=%s, %dms)", target.isoformat(), status, duration_ms)


def main():
    import argparse
    parser = argparse.ArgumentParser(description="Gera briefing diário Órbita Metrics")
    parser.add_argument("date", nargs="?", help="Data YYYY-MM-DD (default: hoje BRT)")
    parser.add_argument("--force", action="store_true",
                        help="Regenera mesmo que já exista briefing para a data")
    parser.add_argument("--dry-run", action="store_true",
                        help="Imprime JSON sem salvar no banco")
    args = parser.parse_args()

    target = date.fromisoformat(args.date) if args.date else today_brt()

    dsn = get_dsn()
    conn = psycopg2.connect(dsn, connect_timeout=15)

    # Checa se já existe briefing (a menos que --force)
    if not args.force and not args.dry_run:
        with conn.cursor() as cur:
            cur.execute("SELECT status FROM daily_briefings WHERE data = %s", (target.isoformat(),))
            row = cur.fetchone()
            if row:
                log.info("Briefing %s já existe (status=%s). Use --force para regenerar.", target, row[0])
                conn.close()
                return

    t0 = time.time()
    try:
        payload, status = build_briefing(conn, target)
        duration_ms = int((time.time() - t0) * 1000)

        if args.dry_run:
            import json as _json
            print(_json.dumps(payload, indent=2, default=str, ensure_ascii=False))
            log.info("--dry-run: briefing não salvo.")
        else:
            upsert_briefing(conn, target, payload, status, duration_ms)

        # Reporta resumo
        log.info("Data: %s | Status: %s | %dms", target.isoformat(), status, duration_ms)
        log.info("Métricas: %d | Anomalias: %d | Vitórias: %d | Forecasts: %d",
                 len(payload["metricas_diarias"]),
                 len(payload["anomalias"]),
                 len(payload["vitorias_24h"]),
                 len(payload["forecasts_resumo"]))

        # Notifica Slack se houver anomalias
        if payload["anomalias"] and not args.dry_run:
            _notify_slack(payload["anomalias"], target.isoformat())
    finally:
        conn.close()


# ============================================================================
# Slack notifications (opcional — só roda se SLACK_ALERTS_WEBHOOK_URL setado)
# ============================================================================

def _notify_slack(anomalias: list[dict], data_str: str) -> None:
    import json as _json
    import urllib.request

    webhook = os.environ.get("SLACK_ALERTS_WEBHOOK_URL")
    if not webhook:
        log.info("SLACK_ALERTS_WEBHOOK_URL ausente — pulando notificação")
        return

    altas = [a for a in anomalias if a.get("severidade") in ("alta", "anomalia_alta")]
    ring = ":rotating_light:" if altas else ":warning:"
    header = f"{ring} Órbita Metrics — {len(altas) or len(anomalias)} anomalia(s) em {data_str}"

    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": header, "emoji": True}},
        {"type": "divider"},
    ]
    for a in anomalias[:8]:
        sev = a.get("severidade", "media")
        pct = f"{(a.get('delta_pct') or 0) * 100:.1f}%" if a.get("delta_pct") is not None else "?"
        valor = a.get("valor")
        baseline = a.get("baseline_30d")
        valor_s = f"{valor:,.0f}".replace(",", ".") if isinstance(valor, (int, float)) else "?"
        baseline_s = f"{baseline:,.0f}".replace(",", ".") if isinstance(baseline, (int, float)) else "?"
        pb = a.get("playbook_sugerido")
        pb_line = f"\n📘 Playbook: `{pb}`" if pb else ""
        blocks.append({
            "type": "section",
            "text": {
                "type": "mrkdwn",
                "text": (
                    f"*{a.get('metrica', 'métrica')}* — severidade *{sev}*\n"
                    f"Valor: `{valor_s}` · Baseline 30d: `{baseline_s}` · Δ {pct}{pb_line}"
                ),
            },
        })

    app_url = os.environ.get("NEXT_PUBLIC_APP_URL", "http://localhost:3000")
    blocks.append({
        "type": "context",
        "elements": [{
            "type": "mrkdwn",
            "text": f"📊 Veja detalhes em <{app_url}/chat|Órbita Metrics chat>",
        }],
    })

    payload = _json.dumps({"text": header, "blocks": blocks}).encode("utf-8")
    req = urllib.request.Request(
        webhook,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            if resp.status == 200:
                log.info("✓ Slack notificado (%d anomalia(s))", len(anomalias))
            else:
                log.warning("Slack respondeu %d", resp.status)
    except Exception as e:
        log.warning("Slack falhou: %s", e)


if __name__ == "__main__":
    main()
