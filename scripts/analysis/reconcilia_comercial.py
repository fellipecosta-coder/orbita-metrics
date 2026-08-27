#!/usr/bin/env python3
"""
Reconciliação do histórico comercial (vendas novas) vs. o que o dashboard mostra.

Lê o CSV padronizado de vendas (jan–mai/2026) e recalcula, com pandas, as mesmas
agregações que os módulos comerciais do dashboard apresentam:
  - KPIs (Cockpit / dashboard_data): faturamento(=montante), cash(=receita), vendas, ticket
  - Funil/Score (funnel_analysis · profile_comparison): vendas e ticket por qualificacao_marketing
  - Equipe: por closer e por SDR
  - Receita/Produto: por produto e por forma de pagamento
  - Origem (sketch p/ #4): por funil e por utm_source/medium

Objetivo: "equilíbrio das informações que constam no dashboard" — comparar os números
do dashboard contra o histórico real. NÃO escreve nada; só imprime o relatório.

Uso:
  python scripts/analysis/reconcilia_comercial.py [caminho_csv]
Default: data/vendas_padronizado_jan-mai-2026.csv
"""

import sys
from pathlib import Path
import pandas as pd

CSV_DEFAULT = "data/vendas_padronizado_jan-mai-2026.csv"
SCORES_ORDER = ["Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado", "Sem ScoreLead"]

# Reaproveita a MESMA normalização do backend (api/shared_constants.py) p/ que o
# agrupamento por SDR/closer/produto bata com o dashboard (sensível a acento/caixa).
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "api"))
try:
    from shared_constants import normalize_sdr, normalize_closer, PRODUCT_ALIASES
    _HAS_NORM = True
    _NORM_ERR = ""
except Exception as e:  # pragma: no cover
    _HAS_NORM = False
    _NORM_ERR = str(e)


def _fix_mojibake(s):
    """Conserta double-encoding (UTF-8 lido como Latin-1): 'SessÃ£o' -> 'Sessão'."""
    if not isinstance(s, str):
        return s
    try:
        return s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s


def brl(v) -> str:
    return f"R${v:,.0f}".replace(",", ".")


def load(path: str) -> pd.DataFrame:
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    # conserta encoding em todas as colunas de texto
    for c in df.columns:
        df[c] = df[c].map(_fix_mojibake)
    # numéricos
    for c in ("receita", "montante"):
        if c in df.columns:
            df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    # datas
    for c in ("data_entrada", "data_agendamento", "data_reuniao", "data_fechamento"):
        if c in df.columns:
            df[c] = pd.to_datetime(df[c], errors="coerce")
    if "data_fechamento" in df.columns:
        df["mes"] = df["data_fechamento"].dt.strftime("%Y-%m")
    # normalização de nomes/produto (mesma do backend) p/ bater com o dashboard
    if _HAS_NORM:
        normalize_sdr(df, "sdr")
        normalize_closer(df, "closer")
        if "produto" in df.columns:
            low = df["produto"].astype(str).str.strip().str.lower()
            df["produto"] = low.map(PRODUCT_ALIASES).fillna(df["produto"])
    return df


def secao(t):
    print("\n" + "=" * 72)
    print(t)
    print("=" * 72)


def tabela_dim(df, col, ordem=None, top=None):
    if col not in df.columns:
        print(f"(coluna '{col}' ausente no arquivo)")
        return
    g = df.groupby(df[col].replace("", "(vazio)"), dropna=False).agg(
        vendas=("montante", "size"),
        montante=("montante", "sum"),
        cash=("receita", "sum"),
    )
    g["ticket"] = (g["montante"] / g["vendas"]).round(0)
    g["%_vendas"] = (g["vendas"] / g["vendas"].sum() * 100).round(1)
    g["%_montante"] = (g["montante"] / g["montante"].sum() * 100).round(1)
    if ordem:
        g = g.reindex([o for o in ordem if o in g.index]).dropna(how="all")
    else:
        g = g.sort_values("montante", ascending=False)
    if top:
        g = g.head(top)
    for idx, r in g.iterrows():
        print(f"  {str(idx)[:30]:<30} {int(r['vendas']):>4}v  "
              f"montante {brl(r['montante']):>12}  ticket {brl(r['ticket']):>10}  "
              f"{r['%_vendas']:>5}%v {r['%_montante']:>5}%R$")


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else CSV_DEFAULT
    p = Path(path)
    if not p.exists():
        print(f"ERRO: arquivo não encontrado: {p}")
        sys.exit(1)

    df = load(str(p))

    secao("INTEGRIDADE DO ARQUIVO")
    print(f"  arquivo            : {p}")
    print(f"  linhas             : {len(df)}")
    print(f"  colunas            : {len(df.columns)}")
    print(f"  normalização nomes : {'ON (shared_constants)' if _HAS_NORM else 'OFF — ' + _NORM_ERR}")
    if "data_fechamento" in df.columns:
        n_bad = df["data_fechamento"].isna().sum()
        print(f"  data_fechamento NaT: {n_bad}")
        print(f"  período fechamento : {df['data_fechamento'].min().date()} → {df['data_fechamento'].max().date()}")
    if "montante" in df.columns:
        print(f"  montante == 0      : {(df['montante'] == 0).sum()}")
    if "receita" in df.columns:
        print(f"  receita  == 0      : {(df['receita'] == 0).sum()} (cash não coletado/0)")
    if "qualificacao_marketing" in df.columns:
        preenchido = (df["qualificacao_marketing"].str.strip() != "").mean() * 100
        print(f"  score preenchido   : {preenchido:.1f}% das vendas tem qualificacao_marketing")

    secao("KPIs POR MÊS (vendas novas = todas as linhas do arquivo)")
    if "mes" in df.columns:
        m = df.groupby("mes").agg(
            vendas=("montante", "size"),
            montante=("montante", "sum"),
            cash=("receita", "sum"),
        )
        m["ticket"] = (m["montante"] / m["vendas"]).round(0)
        m["%cash"] = (m["cash"] / m["montante"] * 100).round(1)
        for mes, r in m.iterrows():
            print(f"  {mes}   {int(r['vendas']):>4}v  montante {brl(r['montante']):>12}  "
                  f"cash {brl(r['cash']):>12}  ticket {brl(r['ticket']):>10}  %cash {r['%cash']:>5}%")
        tot = df.agg(vendas=("montante", "size"), montante=("montante", "sum"), cash=("receita", "sum"))
        nv, mt, ch = len(df), df["montante"].sum(), df["receita"].sum()
        print("  " + "-" * 68)
        print(f"  TOTAL  {nv:>4}v  montante {brl(mt):>12}  cash {brl(ch):>12}  "
              f"ticket {brl(mt/nv if nv else 0):>10}  %cash {ch/mt*100 if mt else 0:>5.1f}%")

    secao("FUNIL/SCORE — vendas por qualificacao_marketing (funnel_analysis · profile)")
    tabela_dim(df, "qualificacao_marketing", ordem=SCORES_ORDER)

    secao("EQUIPE — por CLOSER (ranking por montante)")
    tabela_dim(df, "closer", top=20)

    secao("EQUIPE — por SDR")
    tabela_dim(df, "sdr", top=20)

    secao("PRODUTO (mix)")
    tabela_dim(df, "produto")

    secao("FORMA DE PAGAMENTO")
    tabela_dim(df, "forma_pagamento")

    secao("ORIGEM (sketch p/ #4) — por funil")
    tabela_dim(df, "funil")

    if "utm_source" in df.columns:
        secao("ORIGEM (sketch) — por utm_source")
        tabela_dim(df, "utm_source", top=15)
    if "utm_medium" in df.columns:
        secao("ORIGEM (sketch) — por utm_medium")
        tabela_dim(df, "utm_medium")

    secao("RECONCILIAÇÃO vs DASHBOARD (dashboard_data hardcoded META_MAI_26)")
    print("  Dashboard usa metas hardcoded p/ Mai/2026:")
    print("    faturamento=2.034.249  fechamentos(vendas)=100")
    if "mes" in df.columns and "2026-05" in set(df["mes"]):
        mai = df[df["mes"] == "2026-05"]
        print(f"  Real mai/2026 (este arquivo): {len(mai)} vendas · "
              f"montante {brl(mai['montante'].sum())} · cash {brl(mai['receita'].sum())}")
        print(f"    → pct_faturamento ~ {mai['montante'].sum()/2_034_249*100:.1f}% da meta · "
              f"pct_fechamentos ~ {len(mai)/100*100:.0f}% da meta")
    print("\n  NOTA: leads/agendamentos/desqualificados NÃO estão neste arquivo (só vendas).")
    print("  Logo, as taxas de conversão do funil (lead→agend→venda) precisam das tabelas")
    print("  leads/agendamentos/perdidos no Supabase — não dá pra reconciliar só com este CSV.")


if __name__ == "__main__":
    main()
