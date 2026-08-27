"""Backfill — popula `reunioes` + `reunioes_pontos` com calls antigas do TL;DV.

Idempotente: roda a mesma `persist_meeting` do webhook (upsert por PK).
Pode ser executado quantas vezes necessário sem duplicar dados.

Uso:
    cd /Users/usuarioaja0032/Documents/orbita-metrics
    python -m api._backfill_reunioes              # 50 calls mais recentes
    python -m api._backfill_reunioes --limit 200  # 200 calls
    python -m api._backfill_reunioes --since 2026-01-01

Env vars necessárias (mesmas do webhook):
    TLDV_API_KEY
    SUPABASE_URL
    SUPABASE_SERVICE_ROLE_KEY
"""

import argparse
import logging
import sys
import time
from datetime import datetime

from api.infrastructure.tldv_client import (
    list_meetings,
    get_meeting,
    get_highlights,
    get_transcript,
    TldvApiError,
)
from api.infrastructure.supabase_client import SupabaseError
from api.services.tldv_service import persist_meeting


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)
logger = logging.getLogger("backfill")


def _meetings_iter(raw):
    """Aceita response no formato `[...]` ou `{results:[...]}`/`{data:[...]}`."""
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        for key in ("results", "data", "meetings"):
            if isinstance(raw.get(key), list):
                return raw[key]
    return []


def _parse_iso(s: str) -> datetime | None:
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None


def _fetch_all_meetings(target: int) -> list[dict]:
    """Pagina via TL;DV API (max 100/página) até atingir `target` ou esgotar."""
    page_size = min(target, 100)
    collected: list[dict] = []
    page = 1
    while len(collected) < target:
        raw = list_meetings(limit=page_size, page=page)
        items = _meetings_iter(raw)
        if not items:
            break
        collected.extend(items)
        total_pages = raw.get("pages") if isinstance(raw, dict) else None
        if total_pages and page >= total_pages:
            break
        page += 1
    return collected[:target]


def run(limit: int, since: str | None) -> tuple[int, int, int]:
    meetings = _fetch_all_meetings(limit)
    logger.info("TL;DV retornou %d meetings (target=%d)", len(meetings), limit)

    since_dt = _parse_iso(since) if since else None
    if since_dt:
        kept = []
        for m in meetings:
            happened = _parse_iso(m.get("happenedAt", ""))
            if happened and happened >= since_dt:
                kept.append(m)
        logger.info("Após filtro since=%s: %d meetings", since, len(kept))
        meetings = kept

    ok = 0
    skipped = 0
    failed = 0

    for i, m in enumerate(meetings, 1):
        meeting_id = m.get("id")
        if not meeting_id:
            skipped += 1
            continue

        # `list_meetings` pode trazer payload reduzido — busca o completo
        try:
            meeting = get_meeting(meeting_id)
        except TldvApiError as exc:
            logger.warning("[%d/%d] %s — falha get_meeting: %s", i, len(meetings), meeting_id, exc)
            failed += 1
            continue

        highlights = None
        try:
            highlights = get_highlights(meeting_id)
        except TldvApiError as exc:
            logger.warning("[%d/%d] %s — sem highlights: %s", i, len(meetings), meeting_id, exc)

        transcript = None
        try:
            transcript = get_transcript(meeting_id)
        except TldvApiError as exc:
            logger.warning("[%d/%d] %s — sem transcript: %s", i, len(meetings), meeting_id, exc)

        try:
            persist_meeting(meeting, highlights, transcript)
            ok += 1
            logger.info("[%d/%d] %s OK (%s)", i, len(meetings), meeting_id, meeting.get("name", ""))
        except SupabaseError as exc:
            failed += 1
            logger.error("[%d/%d] %s — falha Supabase: %s", i, len(meetings), meeting_id, exc)

        # rate-limit defensivo (TL;DV não documenta, mas evita 429)
        time.sleep(0.2)

    return ok, skipped, failed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=50, help="Quantas calls buscar (default: 50)")
    parser.add_argument("--since", type=str, default=None, help="Data ISO (ex: 2026-01-01) — filtra calls a partir dessa data")
    args = parser.parse_args()

    ok, skipped, failed = run(args.limit, args.since)
    logger.info("=== Backfill concluído: %d ok | %d skipped | %d failed ===", ok, skipped, failed)
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
