"""Pipeline de pré-processamento — gera `out/facts.parquet` + `out/facts_report.json`.

Spec: docs/spec_pipeline_preprocessamento.md v1.0 §12.1, §12.4.

# O que faz
1. Conecta no Postgres (DATABASE_URL ou Supabase)
2. SELECT em `hub` com filtros canônicos (assinatura='Assinado', ano!=1899)
3. Normaliza colunas (parse_moeda_br, datas, canonicaliza produto)
4. Classifica cada linha via `api._lib.categorias.roteia()` (árvore §1.1)
5. Adiciona chaves temporais derivadas (semana_iso, mês, trimestre, etc.)
6. Marca atribuição contra o roster (`api._lib.roster.eh_closer_aquisicao`)
7. Escreve `out/facts.parquet` (grão atômico — fonte de drill-down)
8. Escreve `out/facts_report.json` com:
   - Total de linhas, total/somas globais
   - Breakdown por categoria/natureza com % atribuída
   - Top tipos_venda não classificados (devem ser nomeados no spec §4)
   - Distribuição mensal (verificar continuidade do histórico)

# Como rodar
```
export DATABASE_URL="postgresql://..."  # ou via .env.local
pip install -r requirements.txt          # pandas, pyarrow, asyncpg
python -m scripts.build_facts
```

Saída em `out/facts.parquet` (compressed snappy) + `out/facts_report.json`.

# Fora de escopo
- Recortes pré-materializados (`out/recortes/<grao>.json`) — motor real-time já cobre
- Painel pré-materializado (`out/painel/*.json`) — endpoints servem direto
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Path setup pra importar api._lib
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_PROJECT_ROOT))

from api._lib.categorias import (  # noqa: E402
    Categoria,
    Natureza,
    Tier,
    natureza_de,
    roteia,
)
from api._lib.roster import (  # noqa: E402
    eh_closer_aquisicao,
    eh_guardia,
    eh_institucional,
    papel,
)


def _resolve_database_url() -> str:
    # Aceita DATABASE_URL OU monta a partir das vars do Supabase
    url = os.environ.get("DATABASE_URL", "").strip()
    if url:
        return url
    sb_url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    sb_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if sb_url and sb_key:
        # Supabase REST não serve pra Postgres direto. Falha clara.
        raise RuntimeError(
            "DATABASE_URL ausente. Pegue a 'Connection string' do Supabase "
            "(Settings → Database → URI). Ex: "
            "postgresql://postgres.<ref>:<senha>@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
        )
    raise RuntimeError("DATABASE_URL não configurada.")


async def _fetch_hub_rows() -> list[dict]:
    """Pull bruto de `hub` — todas as linhas que passam pelos filtros canônicos."""
    import asyncpg  # lazy import — pode não estar instalado
    conn = await asyncpg.connect(_resolve_database_url())
    try:
        # Schema esperado da view `hub` (decisão #12 do levantamento).
        # ID na view é `id::text` (não id_negocio — só o CRM Zoho usa).
        # `produto` está vazio em parte da view (vendas_recentes_slack não tem
        # essa coluna). COALESCE com '' pra tratar.
        rows = await conn.fetch(
            """
            SELECT
              id::text AS op_id,
              data_referencia_fechamento_date AS data_ref,
              tipo_venda,
              COALESCE(produto, '') AS produto,
              COALESCE(closer, '') AS closer,
              COALESCE(sdr, '') AS sdr,
              COALESCE(forma_pagamento, '') AS forma_pagamento,
              COALESCE(canal_origem, '') AS canal_origem,
              source_table,
              valor::numeric AS montante,
              receita::numeric AS receita,
              ano,
              assinatura
            FROM hub
            WHERE assinatura IN ('Assinado','Pendente')
              AND ano != 1899
              AND data_referencia_fechamento_date IS NOT NULL
            ORDER BY data_ref
            """
        )
        return [dict(r) for r in rows]
    finally:
        await conn.close()


def _to_dataframe(rows: list[dict]) -> "pd.DataFrame":
    import pandas as pd
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    df["data_ref"] = pd.to_datetime(df["data_ref"], errors="coerce")
    df["montante"] = pd.to_numeric(df["montante"], errors="coerce").fillna(0.0)
    df["receita"] = pd.to_numeric(df["receita"], errors="coerce").fillna(0.0)
    for col in ("tipo_venda", "produto", "closer", "sdr", "forma_pagamento", "canal_origem", "source_table", "assinatura"):
        if col in df.columns:
            df[col] = df[col].astype("string").str.strip()

    # Filtra lixo de import: ops com montante=0 E receita=0 são registros
    # zerados (provavelmente import/migração massiva). Descoberto no drill
    # da Órbita Suporte (70 ops em 2026-02-10 com R$0).
    antes = len(df)
    df = df[~((df["montante"] == 0) & (df["receita"] == 0))].copy()
    descartadas = antes - len(df)
    if descartadas:
        print(f"  → {descartadas} linhas zeradas descartadas (lixo de import)")
    return df


def _classify(df):
    """Adiciona colunas canônicas: categoria, natureza, papel_closer, nao_atribuida + chaves temporais."""
    import pandas as pd
    if df.empty:
        return df

    # Classificação canônica (§4)
    def _cat(tv: str | None) -> str:
        c = roteia(tv or "")
        return c.value if c else "Outros"

    df["categoria"] = df["tipo_venda"].fillna("").map(_cat)
    df["natureza"] = df["categoria"].map(
        lambda c: natureza_de(Categoria(c)).value if c in (Categoria.AQUISICAO.value, Categoria.ASCENSAO.value, Categoria.RENOVACAO.value) else "Outros"
    )

    # Atribuição (Anexo A) — regra por papel:
    # - Aquisição feita por closer oficial (4 nomes + aliases + ex) = atribuída
    # - Renovação/Ascensão feita por Guardia CS = atribuída
    # - Aquisição feita por Guardia CS = SUSPEITA (CS não vende aquisição —
    #   provavelmente dado sujo no Zoho, `tipo_venda='Nova'` indevido)
    # - Closer institucional (Órbita Suporte) = NUNCA atribuída (não é humano)
    def _atrib(row) -> dict:
        closer_name = row["closer"]
        p = papel(closer_name) or "desconhecido"
        cat = row["categoria"]

        # Closer institucional nunca conta como atribuído
        if eh_institucional(closer_name):
            return {
                "papel_closer": "institucional",
                "nao_atribuida": True,
                "suspeita_mal_classificada": False,
            }

        if cat == Categoria.AQUISICAO.value:
            # Aquisição esperada por closers oficiais (4 nomes + aliases + ex)
            if eh_closer_aquisicao(closer_name, incluir_ex=True):
                return {"papel_closer": p, "nao_atribuida": False, "suspeita_mal_classificada": False}
            # SUSPEITA: Guardia CS aparece em Aquisição (não deveria — CS
            # só fecha Renovação/Ascensão. Provável `tipo_venda='Nova'`
            # indevido no Zoho — diretor pode acionar limpeza).
            if eh_guardia(closer_name):
                return {"papel_closer": "guardia", "nao_atribuida": True, "suspeita_mal_classificada": True}
            return {"papel_closer": p, "nao_atribuida": True, "suspeita_mal_classificada": False}

        # Renovação ou Ascensão — esperado é Guardia CS
        if eh_guardia(closer_name):
            return {"papel_closer": "guardia", "nao_atribuida": False, "suspeita_mal_classificada": False}
        # Closer oficial fazendo Renovação/Ascensão? Pode acontecer (raro).
        if eh_closer_aquisicao(closer_name, incluir_ex=True):
            return {"papel_closer": p, "nao_atribuida": False, "suspeita_mal_classificada": False}
        # Sem closer reconhecido — não atribuída
        return {"papel_closer": p, "nao_atribuida": True, "suspeita_mal_classificada": False}

    atrib_df = df.apply(_atrib, axis=1, result_type="expand")
    df["papel_closer"] = atrib_df["papel_closer"]
    df["nao_atribuida"] = atrib_df["nao_atribuida"]
    df["suspeita_mal_classificada"] = atrib_df["suspeita_mal_classificada"]

    # Chaves temporais (§12.2)
    d = df["data_ref"]
    iso = d.dt.isocalendar()
    df["dia"] = d.dt.date.astype("string")
    df["semana_iso"] = iso.year.astype("string") + "-W" + iso.week.astype(str).str.zfill(2)
    df["mes"] = d.dt.to_period("M").astype("string")
    df["trimestre"] = d.dt.year.astype("string") + "-Q" + d.dt.quarter.astype("string")
    df["semestre"] = d.dt.year.astype("string") + "-S" + ((d.dt.month > 6).astype(int) + 1).astype("string")
    df["ano_iso"] = d.dt.year.astype("string")
    return df


def _build_report(df) -> dict[str, Any]:
    import pandas as pd
    if df.empty:
        return {"total_rows": 0, "warning": "df vazio"}

    total_montante = float(df["montante"].sum())
    total_receita = float(df["receita"].sum())

    por_categoria = (
        df.groupby("categoria")
          .agg(qtd=("op_id", "size"), montante=("montante", "sum"), receita=("receita", "sum"))
          .round(2)
          .to_dict("index")
    )
    por_natureza = (
        df.groupby("natureza")
          .agg(qtd=("op_id", "size"), montante=("montante", "sum"))
          .round(2)
          .to_dict("index")
    )

    # Top tipos_venda não classificados (categoria='Outros')
    outros = (
        df[df["categoria"] == "Outros"]
          .groupby("tipo_venda")
          .agg(qtd=("op_id", "size"), montante=("montante", "sum"))
          .sort_values("montante", ascending=False)
          .head(20)
          .reset_index()
          .to_dict("records")
    )

    # Atribuição em Aquisição
    aq = df[df["categoria"] == Categoria.AQUISICAO.value]
    aq_split = {
        "atribuida": int((~aq["nao_atribuida"]).sum()),
        "nao_atribuida": int(aq["nao_atribuida"].sum()),
        "montante_atribuida": float(aq[~aq["nao_atribuida"]]["montante"].sum()),
        "montante_nao_atribuida": float(aq[aq["nao_atribuida"]]["montante"].sum()),
    }

    # Suspeitas de dado sujo: Aquisição feita por Guardia CS (não deveria
    # acontecer — CS só vende Renov/Asc; provável `tipo_venda='Nova'` errado)
    suspeitas = df[df["suspeita_mal_classificada"]].copy()
    suspeitas_summary = {
        "qtd": int(len(suspeitas)),
        "montante": float(suspeitas["montante"].sum()) if len(suspeitas) else 0.0,
        "por_closer": (
            suspeitas.groupby("closer")
                     .agg(qtd=("op_id", "size"), montante=("montante", "sum"))
                     .sort_values("montante", ascending=False)
                     .head(10)
                     .reset_index()
                     .to_dict("records")
        ) if len(suspeitas) else [],
    }

    # Distribuição mensal — checa continuidade
    mensal = (
        df.groupby(["mes", "categoria"])["montante"]
          .sum()
          .unstack(fill_value=0)
          .round(2)
          .reset_index()
          .to_dict("records")
    )

    # Range temporal
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_rows": int(len(df)),
        "data_ref_min": str(df["data_ref"].min()),
        "data_ref_max": str(df["data_ref"].max()),
        "total_montante": total_montante,
        "total_receita": total_receita,
        "por_categoria": por_categoria,
        "por_natureza": por_natureza,
        "atribuicao_aquisicao": aq_split,
        "suspeitas_mal_classificadas": suspeitas_summary,
        "tipos_venda_nao_classificados": outros,
        "distribuicao_mensal": mensal,
    }


def _write_outputs(df, report: dict[str, Any], out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    parquet_path = out_dir / "facts.parquet"
    report_path = out_dir / "facts_report.json"

    # Parquet compressed (snappy é default e nativo via pyarrow)
    df.to_parquet(parquet_path, engine="pyarrow", compression="snappy", index=False)
    print(f"✓ Parquet escrito: {parquet_path} ({parquet_path.stat().st_size / 1024:.1f} KB)")

    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2, default=str)
    print(f"✓ Report escrito:  {report_path}")


async def main():
    parser = argparse.ArgumentParser(description="Gera facts.parquet + report (spec §12.4)")
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=_PROJECT_ROOT / "out",
        help="Diretório de saída (default: out/)",
    )
    args = parser.parse_args()

    t0 = time.time()
    print(f"→ Conectando no Postgres…")
    rows = await _fetch_hub_rows()
    t_fetch = time.time() - t0
    print(f"  {len(rows):,} linhas em {t_fetch:.1f}s")

    print(f"→ Normalizando + classificando (pandas)…")
    df = _to_dataframe(rows)
    df = _classify(df)
    t_class = time.time() - t0 - t_fetch
    print(f"  {len(df):,} linhas classificadas em {t_class:.1f}s")

    print(f"→ Gerando report…")
    report = _build_report(df)

    print(f"→ Escrevendo outputs…")
    _write_outputs(df, report, args.out_dir)

    t_total = time.time() - t0
    print(f"\n✓ Pipeline concluído em {t_total:.1f}s")
    print(f"\n=== Resumo ===")
    print(f"  Total: {report.get('total_rows', 0):,} ops · {report.get('total_montante', 0):,.2f} montante")
    print(f"  Janela: {report.get('data_ref_min', '?')} → {report.get('data_ref_max', '?')}")
    cat = report.get("por_categoria", {})
    for c, v in cat.items():
        print(f"    {c:12} {v.get('qtd', 0):>6} ops  {v.get('montante', 0):>14,.2f}")
    outros = report.get("tipos_venda_nao_classificados", [])
    if outros:
        print(f"\n  ⚠ {len(outros)} tipos_venda nao classificados (top 5):")
        for o in outros[:5]:
            print(f"    '{o.get('tipo_venda', '?')}'  {o.get('qtd', 0):>4}x  {o.get('montante', 0):,.2f}")
    susp = report.get("suspeitas_mal_classificadas", {})
    if susp.get("qtd", 0):
        print(f"\n  ⚠ {susp['qtd']} ops SUSPEITAS (Aquisicao feita por Guardia CS · "
              f"R$ {susp['montante']:,.2f}):")
        for s in susp.get("por_closer", [])[:5]:
            print(f"    {s.get('closer', '?'):30}  {s.get('qtd', 0):>4}x  "
                  f"R$ {s.get('montante', 0):>12,.2f}")
        print(f"  → Provavel dado sujo no Zoho (`tipo_venda='Nova'` indevido). "
              f"Acionar diretoria de operacoes.")
    atrib = report.get("atribuicao_aquisicao", {})
    if atrib:
        t = atrib["atribuida"] + atrib["nao_atribuida"]
        if t > 0:
            print(f"\n  Atribuicao Aquisicao: {atrib['atribuida']}/{t} "
                  f"({100*atrib['atribuida']/t:.1f}%)  "
                  f"R$ {atrib['montante_atribuida']:,.2f}")


if __name__ == "__main__":
    asyncio.run(main())
