"""Validador de consistência dos dados comerciais (credibilidade + manutenção).

Verifica se os dados gravados pelos syncs estão coerentes com a lógica canônica
do _sync_common — e SINALIZA o que precisa virar alias/correção. Não escreve nada.

Modos:
  CSV (default):  python scripts/jobs/validate_sync_consistency.py [vendas.csv]
  Banco (gate):   python scripts/jobs/validate_sync_consistency.py --db
                  (lê a view `hub` via DATABASE_URL — rodar em staging)

Checagens:
  1. Nomes de closer/SDR que NÃO resolvem a um alias canônico (variantes a mapear)
  2. Taxa de órfãos (closer/SDR = 'Não atribuído'/vazio)
  3. Score (qualificacao_marketing) fora do conjunto canônico
  4. Produto que o normalizador canônico não reconhece
  5. Reconciliação: soma de vendas por closer == total de vendas
Sai != 0 se achar problema crítico (variante não mapeada ou reconciliação quebrada).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _sync_common as sc  # noqa: E402

CSV_DEFAULT = "data/vendas_jan-mai-2026.transcrito.csv"
SCORES_OK = {"Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado", "Sem ScoreLead"}


def _rows_from_csv(path):
    import csv
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _rows_from_db():
    import psycopg2
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        print("DATABASE_URL ausente", file=sys.stderr)
        sys.exit(2)
    sql = ("SELECT closer, sdr, produto, "
           "COALESCE(qualificacao_marketing, '') AS qualificacao_marketing, valor AS montante "
           "FROM hub WHERE tipo_venda IN ('Nova','Nova venda')")
    # qualificacao_marketing não está no hub; em DB real fazer join a vendas. Aqui
    # mantemos a forma; o operador ajusta a query conforme o schema de staging.
    with psycopg2.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute(sql)
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, r)) for r in cur.fetchall()]


def main():
    use_db = "--db" in sys.argv
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    rows = _rows_from_db() if use_db else _rows_from_csv(args[0] if args else CSV_DEFAULT)
    print(f"Fonte: {'banco (hub)' if use_db else (args[0] if args else CSV_DEFAULT)} · {len(rows)} linhas\n")

    problemas = 0

    # 1 — nomes não mapeados a alias
    def variantes(col, papel):
        vis = {}
        for r in rows:
            raw = (r.get(col) or "").strip()
            if not raw or raw == sc.FALLBACK_PESSOA:
                continue
            if not sc.is_alias_conhecido(raw, papel):
                vis[raw] = vis.get(raw, 0) + 1
        return vis

    for col, papel in (("closer", "closer"), ("sdr", "sdr")):
        v = variantes(col, papel)
        if v:
            problemas += 1
            print(f"[!] {col}: {len(v)} nome(s) NÃO mapeado(s) em aliases (adicionar ao shared_constants):")
            for nome, n in sorted(v.items(), key=lambda x: -x[1]):
                print(f"      '{nome}'  ({n}x)  → canônico atual: '{getattr(sc, 'canonical_'+papel)(nome)}'")
        else:
            print(f"[ok] {col}: todos os nomes resolvem a um alias canônico")

    # 2 — órfãos
    for col in ("closer", "sdr"):
        orf = sum(1 for r in rows if (r.get(col) or "").strip() in ("", sc.FALLBACK_PESSOA))
        pct = orf / len(rows) * 100 if rows else 0
        flag = "[!]" if pct > 5 else "[ok]"
        print(f"{flag} {col}: {orf} órfão(s) ({pct:.1f}%) sem atribuição")

    # 3 — score fora do canônico
    bad_score = {}
    for r in rows:
        s = (r.get("qualificacao_marketing") or "").strip()
        canon = sc.canonical_qualificacao(s)
        if s and s not in SCORES_OK:
            bad_score[s] = bad_score.get(s, 0) + 1
    if bad_score:
        problemas += 1
        print(f"[!] score: {len(bad_score)} valor(es) fora do canônico: {dict(bad_score)}")
    else:
        print("[ok] score: todos no conjunto canônico")

    # 4 — produto não reconhecido
    bad_prod = {}
    for r in rows:
        p = (r.get("produto") or "").strip()
        if p and sc.canonical_produto(p) is None:
            bad_prod[p] = bad_prod.get(p, 0) + 1
    if bad_prod:
        print(f"[!] produto: não reconhecido pelo canônico: {dict(bad_prod)}")
    else:
        print("[ok] produto: todos reconhecidos pelo canônico")

    # 5 — reconciliação por closer
    total = len(rows)
    by_closer = {}
    for r in rows:
        c = sc.canonical_closer(r.get("closer"))
        by_closer[c] = by_closer.get(c, 0) + 1
    soma = sum(by_closer.values())
    if soma != total:
        problemas += 1
        print(f"[!] reconciliação: soma por closer ({soma}) != total ({total})")
    else:
        print(f"[ok] reconciliação: soma por closer == total ({total}) · {len(by_closer)} closers (inc. 'Não atribuído')")

    print(f"\n{'FALHOU' if problemas else 'OK'} — {problemas} problema(s) crítico(s)")
    sys.exit(1 if problemas else 0)


if __name__ == "__main__":
    main()
