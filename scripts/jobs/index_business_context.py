"""Indexa /contexto/business/*.md no Supabase (tabela business_context_docs).

Rodar:
    # local
    python scripts/jobs/index_business_context.py

    # CI (.github/workflows/index_business_context.yml)
    # Trigger: push em contexto/business/**

Dependencies:
    pip install psycopg2-binary pyyaml python-dotenv

Comportamento:
- Para cada .md em /contexto/business/, parseia front-matter YAML.
- Calcula hash sha256 do corpo.
- Faz upsert por `path` na tabela.
- Remove registros cujo path não existe mais.
- Reporta contagem ao final.
"""

import hashlib
import os
import re
import sys
from pathlib import Path

try:
    import yaml
except ImportError:
    print("pip install pyyaml", file=sys.stderr)
    sys.exit(1)

try:
    import psycopg2
    from psycopg2.extras import execute_values
except ImportError:
    print("pip install psycopg2-binary", file=sys.stderr)
    sys.exit(1)

try:
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(".env.local")  # Next.js convention
except ImportError:
    pass


ROOT = Path(__file__).resolve().parents[2]
BUSINESS_DIR = ROOT / "contexto" / "business"

FRONT_MATTER_RE = re.compile(r"^---\n(.*?)\n---\n(.*)", re.DOTALL)


def get_supabase_url_and_key():
    """Resolve URL Postgres direta. Aceita DATABASE_URL ou monta a partir das credenciais Supabase."""
    direct = os.environ.get("DATABASE_URL")
    if direct:
        return direct

    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    db_password = os.environ.get("SUPABASE_DB_PASSWORD") or os.environ.get("POSTGRES_PASSWORD")
    if url and db_password:
        # https://<project>.supabase.co → db.<project>.supabase.co
        project = url.replace("https://", "").split(".")[0]
        return f"postgresql://postgres:{db_password}@db.{project}.supabase.co:5432/postgres"

    raise RuntimeError(
        "Configure DATABASE_URL ou (NEXT_PUBLIC_SUPABASE_URL + SUPABASE_DB_PASSWORD) no .env"
    )


def parse_markdown(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    m = FRONT_MATTER_RE.match(raw)
    if not m:
        # Sem front matter — usar defaults
        return {
            "front_matter": {},
            "content": raw,
        }
    try:
        front = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError as e:
        print(f"⚠ front matter inválido em {path}: {e}")
        front = {}
    return {"front_matter": front, "content": m.group(2)}


def to_record(rel_path: str, parsed: dict) -> dict:
    front = parsed["front_matter"]
    content = parsed["content"]
    return {
        "path": rel_path,
        "title": front.get("title") or rel_path,
        "type": front.get("type") or "dominio",
        "domain": front.get("domain"),
        "related_metrics": front.get("related_metrics") or [],
        "tags": front.get("tags") or [],
        "content": content,
        "content_hash": hashlib.sha256(content.encode("utf-8")).hexdigest(),
        "owner": front.get("owner"),
        "status": front.get("status") or "vigente",
        "created_at": front.get("created_at"),
        "updated_at": front.get("updated_at"),
        # Campos da migration 015 — preenchidos só pra reuniao/onboarding
        "meeting_type": front.get("meeting_type"),
        "meeting_date": front.get("date") if front.get("type") in ("reuniao", "onboarding") else None,
        "participants": front.get("participants") or None,
        "related_people": front.get("related_people") or None,
        "fonte": front.get("fonte"),
    }


def main():
    if not BUSINESS_DIR.exists():
        print(f"✗ {BUSINESS_DIR} não existe")
        sys.exit(1)

    dsn = get_supabase_url_and_key()
    md_files = sorted(BUSINESS_DIR.rglob("*.md"))
    print(f"Encontrados {len(md_files)} arquivos .md em {BUSINESS_DIR.relative_to(ROOT)}/")

    records = []
    for p in md_files:
        rel = str(p.relative_to(ROOT)).replace("\\", "/")
        parsed = parse_markdown(p)
        records.append(to_record(rel, parsed))

    conn = psycopg2.connect(dsn)
    conn.autocommit = False
    cur = conn.cursor()

    try:
        # Upsert
        upsert_sql = """
            INSERT INTO business_context_docs
              (path, title, type, domain, related_metrics, tags, content, content_hash,
               owner, status, created_at, updated_at, indexed_at,
               meeting_type, meeting_date, participants, related_people, fonte)
            VALUES %s
            ON CONFLICT (path) DO UPDATE SET
              title = EXCLUDED.title,
              type = EXCLUDED.type,
              domain = EXCLUDED.domain,
              related_metrics = EXCLUDED.related_metrics,
              tags = EXCLUDED.tags,
              content = EXCLUDED.content,
              content_hash = EXCLUDED.content_hash,
              owner = EXCLUDED.owner,
              status = EXCLUDED.status,
              updated_at = EXCLUDED.updated_at,
              indexed_at = NOW(),
              meeting_type = EXCLUDED.meeting_type,
              meeting_date = EXCLUDED.meeting_date,
              participants = EXCLUDED.participants,
              related_people = EXCLUDED.related_people,
              fonte = EXCLUDED.fonte
            WHERE business_context_docs.content_hash IS DISTINCT FROM EXCLUDED.content_hash
        """
        rows = [
            (
                r["path"], r["title"], r["type"], r["domain"],
                r["related_metrics"], r["tags"], r["content"], r["content_hash"],
                r["owner"], r["status"], r["created_at"], r["updated_at"], None,
                r["meeting_type"], r["meeting_date"], r["participants"],
                r["related_people"], r["fonte"],
            )
            for r in records
        ]
        execute_values(cur, upsert_sql, rows, template=None)
        upserted = cur.rowcount

        # Remove docs cujo path desapareceu
        current_paths = [r["path"] for r in records]
        cur.execute(
            "DELETE FROM business_context_docs WHERE path != ALL(%s)",
            (current_paths,),
        )
        removed = cur.rowcount

        conn.commit()
        print(f"✓ upserted: {upserted}")
        print(f"✓ removed: {removed}")
        print(f"✓ total agora no DB: {len(records)}")
    except Exception as e:
        conn.rollback()
        print(f"✗ erro: {e}", file=sys.stderr)
        sys.exit(2)
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    main()
