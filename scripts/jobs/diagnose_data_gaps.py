"""Diagnóstico de gaps de dados — cs_renovacoes_ascensoes e daily_briefings.

Uso:
    python scripts/jobs/diagnose_data_gaps.py

Mostra:
    1. Últimas linhas de cs_renovacoes_ascensoes (por data de fechamento)
    2. Quantas linhas existem por mês
    3. Status de daily_briefings (quantas datas têm briefing)
    4. Checklist do que precisa ser feito

Para carregar cs_renovacoes de maio/26:
    python scripts/jobs/ingest_cs_renovacoes.py <path_ao_csv> --source-tag maio-2026

Para forçar geração de daily_briefings:
    python scripts/jobs/generate_daily_briefing.py --force --date 2026-06-05
"""

from __future__ import annotations
import os
import sys

try:
    import psycopg2
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(f"pip install psycopg2-binary python-dotenv ({e})", file=sys.stderr)
    sys.exit(1)

DB_URL = os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL") or os.environ.get("POSTGRES_URL")
if not DB_URL:
    print("❌  Defina DATABASE_URL (ou SUPABASE_DB_URL) no .env.local", file=sys.stderr)
    sys.exit(1)

RESET = "\033[0m"
GREEN = "\033[32m"
YELLOW = "\033[33m"
RED = "\033[31m"
BOLD = "\033[1m"

def ok(msg): print(f"  {GREEN}✓{RESET} {msg}")
def warn(msg): print(f"  {YELLOW}⚠{RESET} {msg}")
def err(msg): print(f"  {RED}✗{RESET} {msg}")
def head(msg): print(f"\n{BOLD}{msg}{RESET}")

conn = psycopg2.connect(DB_URL)
cur = conn.cursor()

# ── 1. cs_renovacoes_ascensoes ─────────────────────────────────────────────
head("1. cs_renovacoes_ascensoes")

cur.execute("SELECT COUNT(*) FROM cs_renovacoes_ascensoes")
total = cur.fetchone()[0]
print(f"  Total de linhas: {BOLD}{total}{RESET}")

cur.execute("""
    SELECT
        date_trunc('month', data_fechamento)::date AS mes,
        COUNT(*) AS qtd,
        SUM(montante) AS montante_total
    FROM cs_renovacoes_ascensoes
    GROUP BY 1 ORDER BY 1 DESC
    LIMIT 6
""")
rows = cur.fetchall()
print("\n  Últimos 6 meses:")
print(f"  {'Mês':<14} {'Qtd':>6} {'Montante':>14}")
print(f"  {'-'*14} {'-'*6} {'-'*14}")
for r in rows:
    mes, qtd, mont = r
    print(f"  {str(mes)[:7]:<14} {qtd:>6} R$ {float(mont or 0):>12,.0f}")

cur.execute("SELECT MAX(data_fechamento) FROM cs_renovacoes_ascensoes")
last = cur.fetchone()[0]
if last and str(last) < "2026-05-01":
    err(f"Último dado: {last}. Maio/2026 não carregado.")
    print("""
  AÇÃO: Forneça o CSV de maio/26 e execute:
    python scripts/jobs/ingest_cs_renovacoes.py <csv> --source-tag maio-2026
""")
elif last:
    ok(f"Último dado: {last}")

# ── 2. hub (VIEW) ─────────────────────────────────────────────────────────
head("2. hub (view unificada)")

cur.execute("""
    SELECT
        date_trunc('month', data_referencia_fechamento_date)::date AS mes,
        tipo_venda,
        COUNT(*) AS qtd,
        SUM(valor) AS total
    FROM hub
    WHERE data_referencia_fechamento_date >= NOW() - INTERVAL '3 months'
    GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC
""")
rows = cur.fetchall()
if rows:
    print(f"  {'Mês':<12} {'Tipo':<20} {'Qtd':>5} {'Total':>14}")
    print(f"  {'-'*12} {'-'*20} {'-'*5} {'-'*14}")
    for r in rows:
        mes, tipo, qtd, total = r
        print(f"  {str(mes)[:7]:<12} {(tipo or 'N/A'):<20} {qtd:>5} R$ {float(total or 0):>12,.0f}")
else:
    warn("Nenhum dado nos últimos 3 meses na view hub.")

# ── 3. daily_briefings ─────────────────────────────────────────────────────
head("3. daily_briefings")

cur.execute("SELECT COUNT(*) FROM daily_briefings")
total_b = cur.fetchone()[0]
print(f"  Total de briefings: {BOLD}{total_b}{RESET}")

if total_b == 0:
    err("Nenhum briefing gerado. O job generate_daily_briefing.py nunca rodou com sucesso.")
    print("""
  AÇÃO: Execute manualmente:
    python scripts/jobs/generate_daily_briefing.py

  Ou force para uma data específica:
    python scripts/jobs/generate_daily_briefing.py --force --date 2026-06-05
""")
else:
    cur.execute("SELECT MAX(data) FROM daily_briefings")
    last_b = cur.fetchone()[0]
    ok(f"Último briefing: {last_b}")

# ── 4. vendas_recentes (Slack gap-filler) ─────────────────────────────────
head("4. vendas_recentes (Slack parser)")

cur.execute("SELECT COUNT(*) FROM vendas_recentes")
total_vr = cur.fetchone()[0]

cur.execute("SELECT COUNT(*) FROM vendas WHERE data_fechamento >= NOW() - INTERVAL '30 days'")
total_v = cur.fetchone()[0]

print(f"  vendas (Sheets, últimos 30d): {BOLD}{total_v}{RESET}")
print(f"  vendas_recentes (Slack):      {BOLD}{total_vr}{RESET}")

gap_pct = (1 - total_vr / max(total_v, 1)) * 100
if gap_pct > 20:
    warn(f"Parser Slack captura ~{100 - gap_pct:.0f}% das vendas. Gap de {gap_pct:.0f}%.")
    print("  AÇÃO: Executar sync_vendas_slack.py com --days 30 e revisar templates não cobertos.")
else:
    ok(f"Cobertura Slack: ~{100 - gap_pct:.0f}%")

# ── 5. agendamentos com comparecimento ─────────────────────────────────────
head("5. agendamentos — status de comparecimento")

cur.execute("""
    SELECT
        comparecimento,
        COUNT(*) AS qtd
    FROM agendamentos
    WHERE data_reuniao >= NOW() - INTERVAL '30 days'
    GROUP BY 1
""")
rows = cur.fetchall()
for r in rows:
    status, qtd = r
    print(f"  {(status or 'Aguardando'):<20} {qtd:>5}")

cur.execute("SELECT COUNT(*) FROM agendamentos WHERE comparecimento IS NULL OR comparecimento = ''")
null_comp = cur.fetchone()[0]
if null_comp > 10:
    warn(f"{null_comp} agendamentos sem status de comparecimento. Executar sync_comparecimentos.py.")

# ── 6. Checklist ────────────────────────────────────────────────────────────
head("6. Checklist de ações")

actions = []
if last and str(last) < "2026-05-01":
    actions.append(("❌", "Carregar cs_renovacoes maio/26: python scripts/jobs/ingest_cs_renovacoes.py <csv> --source-tag maio-2026"))
if total_b == 0:
    actions.append(("❌", "Gerar daily_briefings: python scripts/jobs/generate_daily_briefing.py"))
if null_comp > 10:
    actions.append(("⚠", f"Sync comparecimentos ({null_comp} em aberto): python scripts/jobs/sync_comparecimentos.py"))
if gap_pct > 30:
    actions.append(("⚠", "Melhorar parser Slack (ver Fase 2b)"))

if not actions:
    ok("Tudo em ordem!")
else:
    for icon, action in actions:
        print(f"  {icon} {action}")

cur.close()
conn.close()
print()
