"""Sincroniza Google Sheets "Planilha Unificada | Datalake Órbita (nova)" → Supabase.

Abas suportadas (mapeadas pra tabelas do schema comercial):
  Leads          → leads
  Agendamentos   → agendamentos
  Vendas         → vendas
  Tráfego        → trafego
  Perdidos       → perdidos
  Comparecimentos→ UPDATE agendamentos.comparecimento (por nome_lead)

UPSERT por `id` da planilha (sempre estável). Dedup automática.

Dependencies:
    pip install gspread oauth2client psycopg2-binary python-dotenv

ENV:
    GOOGLE_CREDENTIALS  — JSON do service account (string)
    DATABASE_URL

CLI:
    python scripts/jobs/sync_sheets.py                    # roda tudo
    python scripts/jobs/sync_sheets.py --only leads,vendas  # só algumas
    python scripts/jobs/sync_sheets.py --dry-run          # não escreve
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from datetime import datetime
from typing import Any, Callable

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _sync_common import (  # lógica canônica compartilhada
    canonical_closer, canonical_sdr, alias_closer, alias_sdr,
)

try:
    import gspread
    import psycopg2
    from psycopg2.extras import execute_values
    from oauth2client.service_account import ServiceAccountCredentials
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError as e:
    print(
        f"pip install gspread oauth2client psycopg2-binary python-dotenv ({e})",
        file=sys.stderr,
    )
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
log = logging.getLogger(__name__)

SPREADSHEET_ID = "1DemoOrbitaPlanilhaFicticiaExemplo000000000"
SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]


# ─── Normalizers ─────────────────────────────────────────────────────────

def parse_date(v: Any) -> str | None:
    """DD/MM/YYYY → 'YYYY-MM-DD'. Aceita também 'YYYY-MM-DD'."""
    if v is None or v == "" or v == "—":
        return None
    s = str(v).strip()
    if not s:
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            d = datetime.strptime(s, fmt).date()
            if d.year < 2020 or d.year > 2100:
                return None
            return d.isoformat()
        except ValueError:
            continue
    # Tenta extrair "DD/MM/YYYY HH:MM:SS"
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        try:
            d = datetime(int(m.group(3)), int(m.group(2)), int(m.group(1))).date()
            return d.isoformat()
        except ValueError:
            pass
    return None


def parse_datetime(v: Any) -> str | None:
    """DD/MM/YYYY HH:MM:SS → 'YYYY-MM-DDTHH:MM:SS-03:00'."""
    if v is None or v == "":
        return None
    s = str(v).strip()
    for fmt in ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            d = datetime.strptime(s, fmt)
            return d.isoformat() + "-03:00"
        except ValueError:
            continue
    iso = parse_date(s)
    return f"{iso}T00:00:00-03:00" if iso else None


def parse_time(v: Any) -> str | None:
    if v is None or v == "":
        return None
    s = str(v).strip()
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            t = datetime.strptime(s, fmt).time()
            return t.isoformat()
        except ValueError:
            continue
    return None


def parse_money(v: Any) -> float | None:
    if v is None or v == "":
        return None
    s = str(v).strip().replace("R$", "").strip()
    if not s or s == "-":
        return None
    # "1.234,56" → "1234.56"
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def parse_int(v: Any) -> int | None:
    if v is None or v == "":
        return None
    s = str(v).strip()
    if not s:
        return None
    try:
        return int(float(s.replace(",", ".")))
    except ValueError:
        return None


def parse_pct(v: Any) -> float | None:
    """'12,34%' ou '12,34' → 12.34"""
    if v is None or v == "":
        return None
    s = str(v).strip().replace("%", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def s_or_none(v: Any) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    return s if s else None


# ─── Normalizadores de campos com CHECK constraint ───────────────────────

def norm_funil(v: Any) -> str | None:
    s = s_or_none(v)
    if not s:
        return None
    low = s.lower()
    if "sessão signature oficial" in low or "sessao signature oficial" in low:
        return "Sessão Signature Oficial"
    if "elementor" in low:
        return "Sessão Signature Elementor"
    if "funil isca" in low:
        return "Sessão Signature Funil Isca"
    if "teste c" in low:
        return "Sessão Signature Teste C"
    if "signature" in low or "signature" in low:
        return "Sessão Signature"
    if "aplicação direta oficial" in low or "aplicacao direta oficial" in low:
        return "Aplicação Direta Oficial"
    if "aplicação direta" in low or "aplicacao direta" in low:
        return "Aplicação Direta"
    if "webin" in low:
        return "Webinário"
    if "social selling" in low:
        return "Social Selling"
    if "palestra" in low:
        return "palestrapati"
    if "antigo" in low:
        return "Fluxo antigo"
    if "desconhecido" in low:
        return "Funil Desconhecido"
    if "outro" in low or low == "":
        return "Outro"
    return "Outro"


def norm_produto(v: Any) -> str | None:
    s = s_or_none(v)
    if not s:
        return None
    up = s.upper().replace(" ", "")
    if "PDAPRO" in up or "PRO" == up:
        return "PDA Pro"
    if "PDASTARTER" in up or "STARTER" in up:
        return "PDA Starter"
    if "MENTORIAANUAL" in up or up == "MENTORIA":
        return "Mentoria Anual"
    if "AUR" in up:
        return "AUR"
    return None


def norm_pagamento(v: Any) -> str | None:
    s = s_or_none(v)
    if not s:
        return None
    low = s.lower()
    if "pix" in low and "recor" in low:
        return "Pix + Recorrência"
    if "pix" in low:
        return "Pix"
    if "cart" in low or "crédito" in low or "credito" in low:
        return "Cartão de Crédito"
    if "recor" in low:
        return "Recorrência"
    return "Pix"  # default


def norm_qualif(v: Any) -> str | None:
    s = s_or_none(v)
    if not s:
        return "Sem ScoreLead"
    low = s.lower()
    if "muito" in low:
        return "Muito Qualificado"
    if "semi" in low or "desqualif" in low:
        return "Semi Desqualificado"
    if "qualific" in low:
        return "Qualificado"
    if "neutro" in low:
        return "Neutro"
    return "Sem ScoreLead"


# ─── Schema mappings ─────────────────────────────────────────────────────
# Cada aba: target_table, id_field (header), column_map: {header: (db_col, transformer)}

D = parse_date
DT = parse_datetime
M = parse_money
I = parse_int
T = parse_time
S = s_or_none
P = parse_pct


SHEETS_MAP: dict[str, dict] = {
    "Leads": {
        "table": "leads",
        "id_field": "ID",
        # Sheets header → (db column, transformer)
        "columns": {
            "ID": ("id", S),
            "Data": ("data", D),
            "Score Lead": ("score_lead", norm_qualif),
            "Nota do Lead": ("nota_lead", M),
            "Funil": ("funil", norm_funil),
            "Formulario": ("formulario", S),
            "Nome": ("nome", S),
            "SDR": ("sdr", alias_sdr),
            "Telefone": ("telefone", S),
            "Instagram": ("instagram", S),
            "E-mail": ("email", S),
            "Área": ("area", S),
            "Formação": ("formacao", S),
            "Como atende hoje?": ("como_atende_hoje", S),
            "Faturamento": ("faturamento", S),
            "Tempo de atuação": ("tempo_atuacao", S),
            "Quantos ML": ("quantos_ml", S),
            "Quanto Tempo Conhece a Pati?": ("tempo_conhece_pati", S),
            "Onde Conheceu?": ("onde_conheceu", S),
            "Quem indicou?": ("quem_indicou", S),
            "Outro (descreva)": ("outro_descreva", S),
            "Pergunta Conexão 1": ("pergunta_conexao_1", S),
            "Pergunta Conexão 2": ("pergunta_conexao_2", S),
            "Url De Origem": ("url_origem", S),
            "utm_source": ("utm_source", S),
            "utm_medium": ("utm_medium", S),
            "utm_campaign": ("utm_campaign", S),
            "utm_term": ("utm_term", S),
            "utm_content": ("utm_content", S),
            "placement": ("placement", S),
            "Data e Hora": ("data_hora", DT),
            "Motivo da Desqualificação": ("motivo_desqualificacao", S),
            "Origem Lead": ("origem_lead", S),
            "Orgitem detalhe": ("origem_lead_detalhe", S),
            "Hoje você já investe em tráfego pago?": ("investe_trafego_pago", S),
        },
    },
    "Agendamentos": {
        "table": "agendamentos",
        "id_field": "ID",
        "columns": {
            "ID": ("id", S),
            "Data de entrada": ("data_entrada", D),
            "Data do agendamento": ("data_agendamento", D),
            "Data Reunião": ("data_reuniao", D),
            "Horario da Reunião": ("horario_reuniao", T),
            "Comparecimento": ("comparecimento", S),
            "Formulario": ("formulario", S),
            "Funil": ("funil", norm_funil),
            "Status": ("status", S),
            "Nome do Lead": ("nome_lead", S),
            "Closer": ("closer", alias_closer),
            "Qualificação Marketing": ("qualificacao_marketing", norm_qualif),
            "Telefone": ("telefone", S),
            "Instagram": ("instagram", S),
            "Formação": ("formacao", S),
            "Como atende hoje?": ("como_atende_hoje", S),
            "Faturamento": ("faturamento", S),
            "Tempo de atuação": ("tempo_atuacao", S),
            "Quantos ML": ("quantos_ml", S),
            "Quanto Tempo Conhece a Pati?": ("tempo_conhece_pati", S),
            "Onde Conheceu?": ("onde_conheceu", S),
            "Quem indicou?": ("quem_indicou", S),
            "Link ZOHO": ("link_zoho", S),
            "SDR": ("sdr", alias_sdr),
            "Trackeamento": ("trackeamento", S),
            "utm_source": ("utm_source", S),
            "utm_medium": ("utm_medium", S),
            "utm_campaign": ("utm_campaign", S),
            "utm_term": ("utm_term", S),
            "utm_content": ("utm_content", S),
        },
    },
    "Vendas": {
        "table": "vendas",
        "id_field": "ID",
        "columns": {
            "ID": ("id", S),
            "Data de entrada": ("data_entrada", D),
            "Data do agendamento": ("data_agendamento", D),
            "Data Reunião": ("data_reuniao", D),
            "Data de Fechamento": ("data_fechamento", D),
            "Nome do Lead": ("nome_lead", S),
            "Produto": ("produto", norm_produto),
            "Forma de pagamento": ("forma_pagamento", norm_pagamento),
            "Receita": ("receita", M),
            "Montante": ("montante", M),
            "Closer": ("closer", S),
            "SDR": ("sdr", S),
            "Qualificação Marketing": ("qualificacao_marketing", norm_qualif),
            "Funil": ("funil", norm_funil),
            "LINK ZOHO": ("link_zoho", S),
            "Trackeamento": ("trackeamento", S),
            "utm_source": ("utm_source", S),
            "utm_medium": ("utm_medium", S),
            "utm_campaign": ("utm_campaign", S),
            "utm_term": ("utm_term", S),
            "utm_content": ("utm_content", S),
            "placement": ("placement", S),
            "Respostas": ("respostas", S),
            "Formação": ("formacao", S),
            "Como atende hoje?": ("como_atende_hoje", S),
            "Faturamento": ("faturamento", S),
            "Tempo de atuação": ("tempo_atuacao", S),
            "Quantos ML": ("quantos_ml", S),
            "Quanto Tempo Conhece a Pati?": ("tempo_conhece_pati", S),
            "Onde Conheceu?": ("onde_conheceu", S),
            "Quem indicou?": ("quem_indicou", S),
            "Outro (descreva)": ("outro_descreva", S),
            "Pergunta Conexão 1": ("pergunta_conexao_1", S),
            "Pergunta Conexão 2": ("pergunta_conexao_2", S),
            # ciclo_dias e ciclo_agendamento_dias são generated columns no DB — ignoradas
        },
    },
    "Tráfego": {
        "table": "trafego",
        "id_field": None,  # sem ID estável; usamos (dia, nome_campanha)
        "columns": {
            "Campaign Name": ("nome_campanha", S),
            "Date": ("dia", D),
            "Reach (Estimated)": ("alcance", I),
            "Impressions": ("impressoes", I),
            "Frequency": ("frequencia", M),
            "Action FB Pixel Lead (Offsite Conversion)": ("leads", I),
            "Cost Per Action Leads": ("custo_por_lead", M),
            "Spend (Cost, Amount Spent)": ("valor_usado_brl", M),
            "CPM (Cost per 1000 Impressions)": ("cpm", M),
            "Action Link Clicks": ("cliques_link", I),
            "Cost Per Action Link Clicks": ("cpc_link", M),
        },
        # Tabela trafego não tem id text. Usaremos UPSERT por (dia, nome_campanha)
        "natural_key": ["dia", "nome_campanha"],
    },
    "Perdidos": {
        "table": "perdidos",
        "id_field": "ID",
        "columns": {
            "ID": ("id", S),
            "Data": ("data", DT),
            "Score Lead": ("score_lead", norm_qualif),
            "Funil": ("funil", norm_funil),
            "Nome": ("nome", S),
            "SDR": ("sdr", alias_sdr),
            "Instagram": ("instagram", S),
            "Motivo da Perda": ("motivo_perda", S),
            "Modificado por": ("modificado_por", S),
            "utm_source": ("utm_source", S),
            "utm_campaign": ("utm_campaign", S),
            "utm_term": ("utm_term", S),
            "utm_content": ("utm_content", S),
            "utm_": ("utm_medium", S),
            "Estágio": ("estagio", S),
        },
    },
}

# Comparecimentos é especial: UPDATE em agendamentos por nome_lead+data
COMPARECIMENTOS_HEADERS = {
    "Nome do Lead": "nome_lead",
    "Status": "comparecimento",
    "Data do Agendamento": "data_agendamento",
}


# ─── Core ────────────────────────────────────────────────────────────────

def _open_sheet():
    creds_raw = os.environ.get("GOOGLE_CREDENTIALS")
    if not creds_raw:
        log.error("GOOGLE_CREDENTIALS ausente")
        sys.exit(1)
    creds = ServiceAccountCredentials.from_json_keyfile_dict(json.loads(creds_raw), SCOPES)
    client = gspread.authorize(creds)
    return client.open_by_key(SPREADSHEET_ID)


def _ws_records(ws, wanted_headers: set[str]) -> list[dict]:
    """Alternativa robusta a get_all_records — lida com headers duplicados/vazios.

    Pega a matriz inteira (.get_all_values()), mantém apenas as colunas cujo header
    está em `wanted_headers` (e usa a primeira ocorrência se houver duplicado).
    """
    rows = ws.get_all_values()
    if not rows:
        return []
    header_row = rows[0]
    # mapeia header → primeiro índice de coluna
    col_idx: dict[str, int] = {}
    for i, h in enumerate(header_row):
        h_norm = h.strip()
        if h_norm in wanted_headers and h_norm not in col_idx:
            col_idx[h_norm] = i
    records = []
    for r in rows[1:]:
        if not any(c.strip() for c in r):
            continue
        rec: dict[str, str] = {}
        for h, idx in col_idx.items():
            rec[h] = r[idx] if idx < len(r) else ""
        records.append(rec)
    return records


def _row_to_record(
    row: dict[str, Any],
    column_map: dict[str, tuple[str, Callable]],
) -> dict[str, Any]:
    rec: dict[str, Any] = {}
    for header, (db_col, transformer) in column_map.items():
        rec[db_col] = transformer(row.get(header))
    return rec


def _upsert_batch(
    conn,
    table: str,
    records: list[dict],
    conflict_cols: list[str],
    update_cols: list[str] | None = None,
):
    if not records:
        return 0
    cols = list(records[0].keys())
    values = [tuple(r.get(c) for c in cols) for r in records]

    placeholders = ", ".join(["%s"] * len(cols))
    cols_quoted = ", ".join(f'"{c}"' for c in cols)
    conflict_quoted = ", ".join(f'"{c}"' for c in conflict_cols)

    if update_cols is None:
        update_cols = [c for c in cols if c not in conflict_cols]
    set_clause = ", ".join(f'"{c}"=EXCLUDED."{c}"' for c in update_cols)

    sql = (
        f"INSERT INTO {table} ({cols_quoted}) VALUES %s "
        f"ON CONFLICT ({conflict_quoted}) DO UPDATE SET {set_clause}"
    )

    with conn.cursor() as cur:
        execute_values(cur, sql, values, template=f"({placeholders})", page_size=100)
    conn.commit()
    return len(records)


def sync_table(
    ss,
    conn,
    tab_name: str,
    config: dict,
    dry_run: bool,
) -> dict:
    log.info("─ Sync %s → %s …", tab_name, config["table"])
    ws = ss.worksheet(tab_name)
    wanted = set(config["columns"].keys())
    raw = _ws_records(ws, wanted)
    log.info("  %d linhas brutas", len(raw))

    records: list[dict] = []
    id_field = config.get("id_field")
    for row in raw:
        # Skip linhas vazias
        if id_field and not str(row.get(id_field, "")).strip():
            # natural key fallback
            if not config.get("natural_key"):
                continue
        try:
            rec = _row_to_record(row, config["columns"])
        except Exception as e:
            log.debug("  pulou linha: %s", e)
            continue

        # Validação mínima por aba
        if id_field and not rec.get("id"):
            continue
        # Trafego precisa de dia + nome_campanha
        if config.get("natural_key"):
            nk = config["natural_key"]
            if any(not rec.get(k) for k in nk):
                continue
        # Hooks pós-transform (defaults pra colunas NOT NULL)
        if config["table"] == "trafego":
            rec.setdefault("nome_anuncio", rec.get("nome_campanha"))
            rec.setdefault("tipo_orcamento_campanha", "Diário")
        elif config["table"] == "vendas":
            # data_entrada NOT NULL — fallback pra data_agendamento ou data_fechamento
            if not rec.get("data_entrada"):
                rec["data_entrada"] = rec.get("data_agendamento") or rec.get("data_fechamento")
            if not rec.get("data_fechamento"):
                rec["data_fechamento"] = rec.get("data_agendamento") or rec.get("data_entrada")
            # closer/sdr — normaliza via aliases compartilhados (_sync_common) +
            # fallback 'Não atribuído' unificado (coluna NOT NULL)
            rec["closer"] = canonical_closer(rec.get("closer"))
            rec["sdr"] = canonical_sdr(rec.get("sdr"))
            # closer_id/sdr_id NOT NULL — usar placeholder
            rec.setdefault("closer_id", "unknown")
            rec.setdefault("sdr_id", "unknown")
            # produto/forma_pagamento NOT NULL — fallback se norm retornou None
            if not rec.get("produto"):
                rec["produto"] = "PDA Pro"
            if not rec.get("forma_pagamento"):
                rec["forma_pagamento"] = "Pix"
            # receita/montante NOT NULL
            if rec.get("receita") is None:
                rec["receita"] = 0
            if rec.get("montante") is None:
                rec["montante"] = 0
        elif config["table"] == "leads":
            if not rec.get("nome"):
                rec["nome"] = "(sem nome)"
        records.append(rec)

    # Dedup interno: planilha pode ter IDs/chaves repetidas. Mantém última.
    conflict_cols = ["id"] if id_field else config.get("natural_key", [])
    if conflict_cols:
        seen: dict = {}
        for r in records:
            key = tuple(r.get(c) for c in conflict_cols)
            seen[key] = r
        before = len(records)
        records = list(seen.values())
        if before > len(records):
            log.info("  dedup: %d → %d", before, len(records))

    log.info("  %d linhas válidas após transform", len(records))

    if dry_run:
        if records:
            log.info("  [dry-run] sample: %s", {k: v for k, v in list(records[0].items())[:6]})
        return {"table": config["table"], "rows": len(records), "dry": True}

    n = _upsert_batch(conn, config["table"], records, conflict_cols)
    log.info("  ✓ %d linhas upserted em %s", n, config["table"])
    return {"table": config["table"], "rows": n, "dry": False}


def sync_comparecimentos(ss, conn, dry_run: bool) -> dict:
    """Comparecimentos é UPDATE em agendamentos.comparecimento por nome_lead."""
    log.info("─ Sync Comparecimentos → UPDATE agendamentos.comparecimento …")
    ws = ss.worksheet("Comparecimentos")
    raw = _ws_records(ws, {"Nome do Lead", "Status", "Data do Agendamento"})

    updates = []
    for row in raw:
        nome = s_or_none(row.get("Nome do Lead"))
        status = s_or_none(row.get("Status"))
        if not nome or not status:
            continue
        # Status na planilha pode ter "Compareceu", "Não compareceu", "Reunião Agendada", "Em negociação", "Ganho" etc.
        if status in ("Compareceu",):
            comp = "Compareceu"
        elif status in ("Não compareceu", "Nao compareceu"):
            comp = "Não compareceu"
        elif status in ("Em negociação", "Sinal/Entrada", "Assinatura", "Ganho"):
            comp = "Compareceu"  # passou da reunião
        elif status in ("Perdido",):
            comp = "Não compareceu"
        else:
            comp = None
        if not comp:
            continue
        updates.append((nome.strip().lower(), comp))

    log.info("  %d updates pendentes", len(updates))
    if dry_run:
        return {"table": "agendamentos (comparecimento)", "rows": len(updates), "dry": True}

    n = 0
    with conn.cursor() as cur:
        for nome_low, comp in updates:
            cur.execute(
                """UPDATE agendamentos SET comparecimento = %s, updated_at = NOW()
                   WHERE lower(trim(nome_lead)) = %s
                   AND comparecimento IS DISTINCT FROM %s""",
                (comp, nome_low, comp),
            )
            n += cur.rowcount
    conn.commit()
    log.info("  ✓ %d agendamentos atualizados", n)
    return {"table": "agendamentos (comparecimento)", "rows": n, "dry": False}


def main():
    only = None
    dry_run = "--dry-run" in sys.argv
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1].lower().split(",")

    ss = _open_sheet()
    log.info("Spreadsheet: %s", ss.title)

    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        log.error("DATABASE_URL ausente"); sys.exit(1)
    conn = psycopg2.connect(dsn, connect_timeout=15)

    results = []
    try:
        for tab, config in SHEETS_MAP.items():
            if only and tab.lower().rstrip("é") not in [o.rstrip("é") for o in only]:
                # match tolerante a acentos
                continue
            try:
                results.append(sync_table(ss, conn, tab, config, dry_run))
            except Exception as e:
                conn.rollback()  # libera transaction abortada
                log.error("✗ %s falhou: %s", tab, e)
                results.append({"table": config["table"], "error": str(e)})

        if not only or any("compare" in o for o in only):
            try:
                results.append(sync_comparecimentos(ss, conn, dry_run))
            except Exception as e:
                conn.rollback()
                log.error("✗ Comparecimentos falhou: %s", e)
    finally:
        conn.close()

    log.info("\n=== RESUMO ===")
    for r in results:
        if "error" in r:
            log.info("  ✗ %s: %s", r["table"], r["error"])
        else:
            tag = "[dry-run]" if r.get("dry") else "✓"
            log.info("  %s %-30s %d linhas", tag, r["table"], r["rows"])

    # Atualiza materialized views após sync (migration 022)
    # Fallback silencioso: OK se migration ainda não rodou em prod.
    if not dry_run:
        try:
            conn2 = psycopg2.connect(dsn, connect_timeout=15)
            with conn2.cursor() as cur:
                cur.execute("SELECT refresh_metrics_views()")
            conn2.commit()
            conn2.close()
            log.info("✓ materialized views atualizadas (daily/weekly/monthly_metrics)")
        except Exception as e:
            log.warning("refresh_metrics_views: %s (OK se migration 022 não rodou ainda)", e)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        log.error("Job falhou: %s", e)
        sys.exit(2)
