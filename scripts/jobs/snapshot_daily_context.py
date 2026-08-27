"""Snapshot diário de Zoho + Slack → contexto recuperável do chat.

Gera 1 doc/dia resumindo o estado operacional (pipeline Zoho live + vendas,
agendamentos, renovações e destaques do #qg-vendas já sincronizados no Supabase)
e faz upsert em business_context_docs como type='diario'. O embed roda depois
(embed_business_context.py) — o chat passa a recuperar "estado de hoje" por
busca semântica/FTS, sem precisar de SQL.

Retenção: mantém os últimos RETENTION_DAYS docs diários (apaga os mais antigos)
pra não inflar o contexto.

Rodar:
    python scripts/jobs/snapshot_daily_context.py            # escreve no DB
    python scripts/jobs/snapshot_daily_context.py --dry-run  # só imprime o markdown
"""

import hashlib
import os
import sys
from datetime import datetime, timedelta, timezone

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
except ImportError:
    print("pip install psycopg2-binary", file=sys.stderr)
    sys.exit(1)

try:
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError:
    pass

BRT = timezone(timedelta(hours=-3))
RETENTION_DAYS = 21
DRY = "--dry-run" in sys.argv


def _fmt_brl(v) -> str:
    try:
        v = float(v or 0)
    except (TypeError, ValueError):
        return "—"
    if abs(v) >= 1_000_000:
        return f"R$ {v/1_000_000:.1f}M".replace(".", ",")
    if abs(v) >= 1_000:
        return f"R$ {round(v/1_000)}k"
    return f"R$ {v:.0f}"


def _zoho_pipeline() -> str:
    """Pipeline aberta do Zoho (live). Degrada p/ '' se a API/import falhar."""
    try:
        sys.path.insert(0, os.getcwd())
        from api.services.zoho_pipeline_service import fetch_pipeline_month, normalize_deal
    except Exception as e:  # noqa: BLE001
        print(f"  (zoho import falhou: {str(e)[:80]})", file=sys.stderr)
        return ""
    try:
        now = datetime.now(BRT)
        deals = [normalize_deal(d) for d in fetch_pipeline_month(now.year, now.month)]
    except Exception as e:  # noqa: BLE001
        print(f"  (zoho fetch falhou: {str(e)[:80]})", file=sys.stderr)
        return ""
    if not deals:
        return ""
    by_stage: dict[str, int] = {}
    neg, ganho_n, ganho_val, parados = [], 0, 0.0, 0
    for d in deals:
        st = d.get("stage") or "—"
        by_stage[st] = by_stage.get(st, 0) + 1
        if st in ("Em negociação", "Sinal/Entrada"):
            neg.append(d)
        if st == "Ganho":
            ganho_n += 1
            ganho_val += float(d.get("amount") or 0)
        dis = d.get("days_in_stage")
        if isinstance(dis, (int, float)) and dis > 7 and st not in ("Ganho", "Perdido", "Perdido - SDR"):
            parados += 1
    lines = ["## Pipeline Zoho (agora)"]
    lines.append("Distribuição por estágio: " + " · ".join(
        f"{s} {n}" for s, n in sorted(by_stage.items(), key=lambda x: -x[1]) if n
    ))
    lines.append(f"- Em negociação/Sinal: **{len(neg)} deals** · {_fmt_brl(sum(float(d.get('amount') or 0) for d in neg))}")
    lines.append(f"- Ganho no mês: {ganho_n} ({_fmt_brl(ganho_val)})")
    lines.append(f"- Leads parados >7d no estágio: {parados}")
    top = sorted(neg, key=lambda d: -float(d.get("amount") or 0))[:8]
    if top:
        lines.append("Maiores em negociação:")
        for d in top:
            lines.append(f"  - {d.get('deal_name','—')} · {_fmt_brl(d.get('amount'))} · closer {d.get('closer') or '—'}")
    return "\n".join(lines)


def _section(cur, title, sql, fmt_row, params=()) -> str:
    cur.execute(sql, params)
    rows = cur.fetchall()
    if not rows:
        return ""
    out = [f"## {title}"]
    out += [fmt_row(r) for r in rows]
    return "\n".join(out)


def build_markdown(cur, hoje) -> tuple[str, str]:
    d7 = (hoje - timedelta(days=7)).isoformat()
    d2 = (hoje - timedelta(days=2)).isoformat()
    hoje_iso = hoje.isoformat()

    parts = []
    pipe = _zoho_pipeline()
    if pipe:
        parts.append(pipe)

    parts.append(_section(
        cur, "Vendas fechadas (últimas 48h)",
        "SELECT data_venda, nome_lead, produto, montante, closer FROM vendas_recentes "
        "WHERE data_venda >= %s ORDER BY data_venda DESC, montante DESC NULLS LAST LIMIT 25",
        lambda r: f"- {r['nome_lead'] or '—'} · {r['produto'] or '—'} · {_fmt_brl(r['montante'])} · {r['closer'] or '—'} ({r['data_venda']})",
        (d2,),
    ))
    parts.append(_section(
        cur, "Renovações & Ascensões (7d)",
        "SELECT data_fechamento, nome_aluno, tipo_venda, produto, montante, vendedora FROM cs_renovacoes_ascensoes "
        "WHERE data_fechamento >= %s ORDER BY data_fechamento DESC LIMIT 25",
        lambda r: f"- {r['nome_aluno'] or '—'} · {r['tipo_venda'] or '—'} · {r['produto'] or '—'} · {_fmt_brl(r['montante'])} · {r['vendedora'] or '—'}",
        (d7,),
    ))
    parts.append(_section(
        cur, "Próximas reuniões (7d, por closer)",
        "SELECT closer, count(*) AS n FROM agendamentos "
        "WHERE data_reuniao >= %s AND data_reuniao <= %s GROUP BY closer ORDER BY n DESC",
        lambda r: f"- {r['closer'] or '(sem closer)'}: {r['n']} agendadas",
        (hoje_iso, (hoje + timedelta(days=7)).isoformat()),
    ))
    parts.append(_section(
        cur, "#qg-vendas — destaques (7d)",
        "SELECT data, autor, texto_resumo, importancia FROM pautas_comerciais "
        "WHERE data >= %s ORDER BY importancia DESC NULLS LAST, data DESC LIMIT 15",
        lambda r: f"- [imp {r['importancia']}] {r['autor'] or '—'}: {(r['texto_resumo'] or '').strip()[:240]} ({r['data']})",
        (d7,),
    ))

    body = "\n\n".join(p for p in parts if p)
    title = f"Resumo diário da operação comercial · {hoje.strftime('%d/%m/%Y')}"
    fm = (
        "---\n"
        f"title: {title}\n"
        "type: dominio\n"
        "subtipo: snapshot-diario\n"
        "domain: operacoes\n"
        f"date: {hoje_iso}\n"
        "status: vigente\n"
        "tags: [diario, snapshot, zoho, slack, pipeline]\n"
        "fonte: snapshot automático (snapshot_daily_context)\n"
        "---\n\n"
        f"# {title}\n\n"
        "> Estado operacional do dia (pipeline Zoho live + vendas/agendamentos/renovações "
        "e destaques do #qg-vendas sincronizados). Use pra responder \"como está hoje / "
        "o que pode fechar / o que rolou essa semana\".\n\n"
    )
    return title, fm + body


def main():
    hoje = datetime.now(BRT).date()
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        print("✗ DATABASE_URL ausente", file=sys.stderr)
        sys.exit(1)
    conn = psycopg2.connect(dsn)
    cur = conn.cursor(cursor_factory=RealDictCursor)

    title, md = build_markdown(cur, hoje)
    if DRY:
        print(md)
        cur.close(); conn.close()
        return

    path = f"contexto/business/diario/{hoje.isoformat()}.md"
    content_hash = hashlib.sha256(md.encode("utf-8")).hexdigest()
    wcur = conn.cursor()
    wcur.execute(
        """
        INSERT INTO business_context_docs
          (path, title, type, domain, related_metrics, tags, content, content_hash,
           status, indexed_at, meeting_date, fonte)
        VALUES (%s,%s,'dominio','operacoes',ARRAY[]::text[],
                ARRAY['diario','snapshot','zoho','slack']::text[],%s,%s,'vigente',NOW(),%s,'snapshot')
        ON CONFLICT (path) DO UPDATE SET
          title=EXCLUDED.title, content=EXCLUDED.content, content_hash=EXCLUDED.content_hash,
          indexed_at=NOW(), meeting_date=EXCLUDED.meeting_date
        """,
        (path, title, md, content_hash, hoje),
    )
    # Retenção: apaga snapshots diários antigos (identificados pelo path, já que
    # o type fica 'dominio' por causa do CHECK constraint).
    cutoff = (hoje - timedelta(days=RETENTION_DAYS)).isoformat()
    wcur.execute(
        "DELETE FROM business_context_docs "
        "WHERE path LIKE 'contexto/business/diario/%%' AND meeting_date < %s",
        (cutoff,),
    )
    removed = wcur.rowcount
    conn.commit()
    wcur.close(); cur.close(); conn.close()
    print(f"✓ snapshot {path} upsertado | diários antigos removidos: {removed}")


if __name__ == "__main__":
    main()
