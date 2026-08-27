"""Gera/atualiza embeddings semânticos de business_context_docs (RAG híbrido).

ADITIVO e desacoplado do index_business_context.py (que cuida do FTS). Roda DEPOIS
dele. Só (re)embedda docs cujo `embedding_hash` != `content_hash` (novos/alterados/
sem embedding) — idempotente e barato.

Embeddings: Gemini `gemini-embedding-001` (3072 dims, taskType=RETRIEVAL_DOCUMENT).
Requer migration 009 aplicada (coluna embedding) e GEMINI_API_KEY.

Rodar:
    python scripts/jobs/embed_business_context.py
"""

import json
import os
import sys
import time
import urllib.request
import urllib.error

try:
    import psycopg2
except ImportError:
    print("pip install psycopg2-binary", file=sys.stderr)
    sys.exit(1)

try:
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")
except ImportError:
    pass

EMBED_MODEL = "gemini-embedding-001"
EMBED_DIMS = 3072
MAX_CHARS = 7000  # ~limite de tokens do gemini-embedding-001 (~2048 tokens)
GEMINI_KEY = os.environ.get("GEMINI_API_KEY")


def _dsn() -> str:
    direct = os.environ.get("DATABASE_URL")
    if direct:
        return direct
    raise RuntimeError("Configure DATABASE_URL no .env")


def embed(text: str, task_type: str, title: str | None = None) -> list[float] | None:
    """Chama Gemini embedContent. Retorna lista de floats ou None em falha."""
    if not GEMINI_KEY:
        raise RuntimeError("GEMINI_API_KEY ausente")
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{EMBED_MODEL}:embedContent?key={GEMINI_KEY}"
    )
    payload: dict = {
        "model": f"models/{EMBED_MODEL}",
        "content": {"parts": [{"text": text[:MAX_CHARS]}]},
        "taskType": task_type,
    }
    if title and task_type == "RETRIEVAL_DOCUMENT":
        payload["title"] = title[:200]
    body = json.dumps(payload).encode("utf-8")
    for attempt in range(4):
        try:
            req = urllib.request.Request(
                url, data=body, headers={"Content-Type": "application/json"}
            )
            r = json.load(urllib.request.urlopen(req, timeout=30))
            vals = r["embedding"]["values"]
            if len(vals) != EMBED_DIMS:
                print(f"  ⚠ dim inesperada {len(vals)} (esperado {EMBED_DIMS})")
            return vals
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 3:
                time.sleep(2 ** attempt * 2)  # backoff: 2s,4s,8s
                continue
            print(f"  ✗ embed HTTP {e.code}: {str(e)[:100]}", file=sys.stderr)
            return None
        except Exception as e:  # noqa: BLE001
            print(f"  ✗ embed erro: {str(e)[:100]}", file=sys.stderr)
            return None
    return None


def _vec_literal(vals: list[float]) -> str:
    return "[" + ",".join(repr(float(v)) for v in vals) + "]"


def main():
    if not GEMINI_KEY:
        print("✗ GEMINI_API_KEY ausente — não dá pra gerar embeddings", file=sys.stderr)
        sys.exit(1)

    conn = psycopg2.connect(_dsn())
    conn.autocommit = False
    cur = conn.cursor()

    # Confirma que a coluna existe (migration 009 aplicada)
    cur.execute(
        "SELECT count(*) FROM information_schema.columns "
        "WHERE table_name='business_context_docs' AND column_name='embedding'"
    )
    if cur.fetchone()[0] == 0:
        print("✗ coluna `embedding` não existe — aplique migrations/009 primeiro", file=sys.stderr)
        sys.exit(2)

    # Docs que precisam (re)embeddar: hash do embedding difere do content_hash atual
    cur.execute(
        """
        SELECT path, title, tags, related_metrics, content, content_hash
        FROM business_context_docs
        WHERE embedding IS NULL
           OR embedding_hash IS DISTINCT FROM content_hash
        ORDER BY path
        """
    )
    pending = cur.fetchall()
    total = cur.execute("SELECT count(*) FROM business_context_docs") or None
    cur.execute("SELECT count(*) FROM business_context_docs")
    total_docs = cur.fetchone()[0]
    print(f"{len(pending)}/{total_docs} docs precisam de (re)embedding")

    done, failed = 0, 0
    for path, title, tags, related_metrics, content, content_hash in pending:
        head = " · ".join(
            filter(None, [title, ", ".join(tags or []), ", ".join(related_metrics or [])])
        )
        text = f"{head}\n\n{content or ''}"
        vec = embed(text, "RETRIEVAL_DOCUMENT", title=title)
        if vec is None:
            failed += 1
            continue
        cur.execute(
            "UPDATE business_context_docs "
            "SET embedding = %s::vector, embedding_model = %s, embedding_hash = %s "
            "WHERE path = %s",
            (_vec_literal(vec), EMBED_MODEL, content_hash, path),
        )
        done += 1
        if done % 10 == 0:
            conn.commit()
            print(f"  … {done} embeddados")
        time.sleep(0.15)  # respeita rate limit

    conn.commit()
    cur.close()
    conn.close()
    print(f"✓ embeddados: {done} | falhas: {failed}")
    if failed:
        sys.exit(3)


if __name__ == "__main__":
    main()
