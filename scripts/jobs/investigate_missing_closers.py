"""Investiga vendas com closer=NULL/vazio no Hub, tentando recuperar via:
  1. Match por nome_lead normalizado em `vendas` (CRM Zoho)
  2. Match fuzzy (primeiro + último nome)
  3. Match por valor exato + data ±7d (quando nome também vazio)
  4. Fetch direto da mensagem no Slack (se SLACK_READ_TOKEN setado)
     — mostra o texto raw pra confirmar se closer estava lá ou não

Output:
  - Lista de matches encontrados (acionável: corrigir Zoho)
  - Sumário: quantos com match exato / fuzzy / valor+data / sem match
  - JSON em out/missing_closers_investigation.json

Uso:
    export DATABASE_URL="postgresql://..."
    export SLACK_READ_TOKEN="xoxb-..."  # opcional — pra fetch das msgs
    .venv/bin/python -m scripts.jobs.investigate_missing_closers
    .venv/bin/python -m scripts.jobs.investigate_missing_closers --fetch-slack
"""
from __future__ import annotations

import argparse
import asyncio
import os
import re
import sys
import unicodedata
from datetime import timedelta
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(_ROOT))


def _norm(s: str | None) -> str:
    """Normaliza nome pra match tolerante: lower + sem acento + sem espaço duplo."""
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    s = re.sub(r"\s+", " ", s.strip().lower())
    return s


async def _conn():
    import asyncpg
    return await asyncpg.connect(os.environ["DATABASE_URL"])


def _extrair_texto_msg(m: dict) -> str:
    """Concatena text + blocks da msg Slack pra capturar todo o conteudo."""
    parts = [m.get("text", "")]
    for block in m.get("blocks", []):
        for el in block.get("elements", []) if isinstance(block, dict) else []:
            if isinstance(el, dict):
                for sub in el.get("elements", []):
                    if isinstance(sub, dict) and sub.get("type") == "text":
                        parts.append(sub.get("text", ""))
    return " ".join(parts)


async def _fetch_slack_msgs_dia(data_iso: str) -> list[dict]:
    """Busca todas as msgs 'VENDA REALIZADA' do dia. Cache em memória.

    Retorna lista de {text, ts, user}. Janela: 00:00 → 23:59 BRT (UTC-3).
    """
    import httpx
    token = os.environ.get("SLACK_READ_TOKEN", "").strip()
    if not token:
        return []
    CANAL = "C058AHEULTX"  # #novas-vendas
    # Converte data BRT pra timestamp UTC (BRT = UTC-3 = +3h em UTC pra mesmo dia)
    from datetime import datetime, timedelta as _td
    try:
        d = datetime.fromisoformat(data_iso)
    except ValueError:
        return []
    # Janela ampla: dia anterior 18:00 BRT → dia seguinte 06:00 BRT (cobre fuso)
    oldest = (d - _td(hours=6)).timestamp()
    latest = (d + _td(hours=30)).timestamp()
    params = {
        "channel": CANAL,
        "oldest": str(oldest),
        "latest": str(latest),
        "limit": "200",
    }
    headers = {"Authorization": f"Bearer {token}"}
    try:
        async with httpx.AsyncClient(timeout=15.0) as cli:
            r = await cli.get(
                "https://slack.com/api/conversations.history",
                params=params, headers=headers,
            )
            data = r.json()
            if not data.get("ok"):
                return [{"_error": data.get("error", "unknown")}]
            return [
                {"text": _extrair_texto_msg(m), "ts": m.get("ts"), "user": m.get("username")}
                for m in data.get("messages", [])
                if "VENDA REALIZADA" in _extrair_texto_msg(m).upper()
            ]
    except Exception as e:
        return [{"_error": str(e)}]


def _fmt_valor_re(montante: float) -> str:
    """Formato esperado da msg do Slack: '108.000' ou '108.000,00' ou '108000'."""
    # Slack usa . como milhar e , decimal. Removemos centavos pra busca solta.
    inteiro = int(round(montante))
    if inteiro < 1000:
        return str(inteiro)
    # Insere . a cada 3 dígitos: 108000 → 108.000
    s = str(inteiro)
    return ".".join([s[max(i-3,0):i] for i in range(len(s), 0, -3)][::-1])


async def main():
    parser = argparse.ArgumentParser(description="Investiga closers vazios em Aquisição")
    parser.add_argument("--fetch-slack", action="store_true",
                        help="Busca msg original no Slack (requer SLACK_READ_TOKEN)")
    args = parser.parse_args()
    conn = await _conn()
    try:
        # 1. Pulla vendas no hub com closer vazio + Aquisição (categoria=Nova)
        # Filtra zerados (importam lixo) e janela das mensagens do Slack (jun/2025+)
        vazios = await conn.fetch(
            """
            SELECT
              id::text AS op_id,
              data_referencia_fechamento_date AS data_ref,
              tipo_venda,
              COALESCE(produto, '') AS produto,
              COALESCE(nome_lead, '') AS nome_lead,
              COALESCE(link_zoho, '') AS link_zoho,
              valor::numeric AS montante,
              receita::numeric AS receita,
              source_table
            FROM hub
            WHERE (closer IS NULL OR trim(closer) = '')
              AND tipo_venda = 'Nova'
              AND assinatura = 'Assinado'
              AND ano != 1899
              AND data_referencia_fechamento_date IS NOT NULL
              AND valor > 0
            ORDER BY data_referencia_fechamento_date DESC
            """
        )
        print(f"→ {len(vazios)} vendas com closer vazio em Aquisição\n")

        if not vazios:
            print("Nada a investigar — todos os closers preenchidos.")
            return

        matches_exatos = []
        matches_fuzzy = []
        matches_valor_data = []
        sem_match = []

        # Pre-cache de vendas (Zoho CRM) com closer preenchido.
        # Coluna na tabela `vendas` é `montante` (a view `hub` que aliases pra `valor`).
        vendas_com_closer = await conn.fetch(
            """
            SELECT
              id::text AS id,
              nome_lead,
              data_fechamento::date AS data,
              montante::numeric AS valor,
              closer,
              link_zoho
            FROM vendas
            WHERE closer IS NOT NULL AND trim(closer) != ''
              AND data_fechamento >= CURRENT_DATE - INTERVAL '24 months'
            """
        )
        # Index por nome normalizado pra busca O(1)
        from collections import defaultdict
        por_nome = defaultdict(list)
        for v in vendas_com_closer:
            por_nome[_norm(v["nome_lead"])].append(v)
        print(f"   pool busca: {len(vendas_com_closer)} vendas com closer (24m)\n")

        # Estratégia 3 (FALLBACK quando nome_lead vazio): match por valor exato
        # + janela temporal ±7 dias. Funciona quando a venda foi registrada em
        # ambos os sources (Slack + Zoho) com mesmo Montante.
        from collections import defaultdict
        por_valor = defaultdict(list)
        for v in vendas_com_closer:
            try:
                key = round(float(v["valor"]))
                por_valor[key].append(v)
            except (TypeError, ValueError):
                pass

        # Tenta match pra cada vazio
        for op in vazios:
            n = _norm(op["nome_lead"])

            # Fallback antes do nome: se nome_lead vazio, tenta valor+data
            if not n:
                op_date = op["data_ref"]
                op_valor = float(op["montante"] or 0)
                cands = por_valor.get(round(op_valor), [])
                # Filtra por janela temporal ±7d
                cands_proximos = [
                    c for c in cands
                    if c["data"] and abs((c["data"] - op_date.date()).days) <= 7
                ]
                if len(cands_proximos) == 1:
                    c = cands_proximos[0]
                    matches_valor_data.append({
                        "vazio_op_id": op["op_id"],
                        "data_ref": str(op_date)[:10],
                        "valor": op_valor,
                        "→ closer": c["closer"],
                        "→ nome_lead": c["nome_lead"],
                        "match_id": c["id"],
                        "data_match": str(c["data"]),
                        "d_diff": abs((c["data"] - op_date.date()).days),
                    })
                    continue
                if len(cands_proximos) > 1:
                    # Ambíguo — múltiplos candidatos. Documenta mas não atribui.
                    matches_valor_data.append({
                        "vazio_op_id": op["op_id"],
                        "data_ref": str(op_date)[:10],
                        "valor": op_valor,
                        "→ closer": "AMBIGUO",
                        "candidatos": [
                            {"id": c["id"], "closer": c["closer"], "nome": c["nome_lead"], "data": str(c["data"])}
                            for c in cands_proximos[:3]
                        ],
                    })
                    continue
                sem_match.append(dict(op))
                continue

            # 1. Match exato por nome_lead
            cands = por_nome.get(n, [])
            if cands:
                # Refina por proximidade temporal e valor
                op_date = op["data_ref"]
                op_valor = float(op["montante"] or 0)
                best = None
                best_score = float("inf")
                for c in cands:
                    if c["data"] is None:
                        continue
                    d_diff = abs((c["data"] - op_date.date()).days)
                    if d_diff > 30:
                        continue  # janela ±30d
                    v_diff = abs(float(c["valor"] or 0) - op_valor) / max(op_valor, 1)
                    if v_diff > 0.20:
                        continue  # tolerância 20%
                    score = d_diff + v_diff * 100
                    if score < best_score:
                        best_score = score
                        best = c
                if best:
                    matches_exatos.append({
                        "vazio_op_id": op["op_id"],
                        "data_ref": str(op_date)[:10],
                        "nome_lead": op["nome_lead"],
                        "produto": op["produto"],
                        "valor": op_valor,
                        "→ closer": best["closer"],
                        "match_id": best["id"],
                        "score": round(best_score, 2),
                    })
                    continue

            # 2. Fuzzy: nome parcial (primeiro nome + sobrenome)
            primeiros = n.split()
            if len(primeiros) >= 2:
                primeiro_ultimo = f"{primeiros[0]} {primeiros[-1]}"
                cands = por_nome.get(primeiro_ultimo, [])
                if cands:
                    matches_fuzzy.append({
                        "vazio_op_id": op["op_id"],
                        "data_ref": str(op["data_ref"])[:10],
                        "nome_lead": op["nome_lead"],
                        "valor": float(op["montante"] or 0),
                        "→ closer": cands[0]["closer"],
                        "match_nome": cands[0]["nome_lead"],
                    })
                    continue

            sem_match.append(dict(op))

        # =====================================================================
        # Output
        # =====================================================================
        print(f"{'='*70}")
        print(f"RESULTADO")
        print(f"{'='*70}")
        print(f"  Match EXATO     (nome + ±30d + ±20% valor): {len(matches_exatos)}")
        print(f"  Match FUZZY     (primeiro+ultimo nome)     : {len(matches_fuzzy)}")
        print(f"  Match VALOR+DATA (sem nome - valor exato ±7d): {len(matches_valor_data)}")
        print(f"  SEM match                                  : {len(sem_match)}")
        print()

        if matches_exatos:
            print(f"=== Matches exatos ===")
            for m in matches_exatos[:20]:
                print(f"  {m['data_ref']}  {m['nome_lead'][:25]:25} "
                      f"R$ {m['valor']:>10,.0f}  → {m['→ closer']}")
            print()

        if matches_fuzzy:
            print(f"=== Matches fuzzy ===")
            for m in matches_fuzzy[:20]:
                print(f"  {m['data_ref']}  {m['nome_lead'][:25]:25} "
                      f"R$ {m['valor']:>10,.0f}  → {m['→ closer']}  "
                      f"(via '{m['match_nome'][:25]}')")
            print()

        if matches_valor_data:
            print(f"=== Matches por VALOR + DATA (sem nome) ===")
            for m in matches_valor_data[:20]:
                if m.get("→ closer") == "AMBIGUO":
                    print(f"  {m['data_ref']}  R$ {m['valor']:>10,.0f}  → AMBIGUO ({len(m['candidatos'])} candidatos)")
                else:
                    print(f"  {m['data_ref']}  R$ {m['valor']:>10,.0f}  "
                          f"→ {m['→ closer']:25}  ({m['→ nome_lead'][:25]}, d±{m['d_diff']})")
            print()

        # Enriquece sem_match com mensagem original do Slack quando flag setada.
        # Estratégia: busca todas as msgs 'VENDA REALIZADA' do mesmo dia da
        # venda no #novas-vendas e filtra por Montante (R$<valor>) no texto.
        slack_textos: dict[str, dict] = {}
        if args.fetch_slack and sem_match and os.environ.get("SLACK_READ_TOKEN"):
            print(f"→ Buscando msgs originais no Slack ({len(sem_match)} vazios)...\n")
            # Cache por dia pra economizar chamadas API (Slack tem rate limit)
            cache_dia: dict[str, list[dict]] = {}
            for op in sem_match:
                op_id = op["op_id"]
                data_iso = str(op["data_ref"])[:10]
                if data_iso not in cache_dia:
                    cache_dia[data_iso] = await _fetch_slack_msgs_dia(data_iso)
                    # Pequeno delay anti rate-limit
                    await asyncio.sleep(0.3)
                msgs_dia = cache_dia[data_iso]
                if msgs_dia and msgs_dia[0].get("_error"):
                    slack_textos[op_id] = {"error": msgs_dia[0]["_error"]}
                    continue
                valor_str = _fmt_valor_re(float(op["montante"] or 0))
                # Filtra msgs do dia que tenham o valor no texto
                cands = [m for m in msgs_dia if valor_str in m["text"]]
                if cands:
                    slack_textos[op_id] = cands[0]
                else:
                    slack_textos[op_id] = {"error": f"valor '{valor_str}' nao bate em {len(msgs_dia)} msgs do dia"}

        if sem_match:
            print(f"=== SEM match (manual review) ===")
            for op in sem_match[:20]:
                op_id = op["op_id"]
                print(f"  {str(op['data_ref'])[:10]}  "
                      f"{(op['nome_lead'] or '(sem nome)')[:30]:30}  "
                      f"R$ {float(op['montante'] or 0):>10,.0f}  src={op['source_table']}")
                txt = slack_textos.get(op_id)
                if txt and "error" not in txt:
                    # Mostra trecho da msg pra inspeção
                    snippet = (txt.get("text") or "")[:500].replace("\n", " | ")
                    print(f"    msg: {snippet}")
                elif txt and "error" in txt:
                    print(f"    slack err: {txt['error']}")
            print()

        # Salva resultado em JSON pra acionar
        import json
        out_path = _ROOT / "out" / "missing_closers_investigation.json"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump({
                "total_vazios": len(vazios),
                "matches_exatos": matches_exatos,
                "matches_fuzzy": matches_fuzzy,
                "matches_valor_data": matches_valor_data,
                "sem_match": [{**op, "data_ref": str(op["data_ref"])[:10],
                              "montante": float(op["montante"] or 0),
                              "receita": float(op["receita"] or 0)}
                              for op in sem_match],
            }, f, ensure_ascii=False, indent=2, default=str)
        print(f"✓ Resultado salvo em: {out_path}")

    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
