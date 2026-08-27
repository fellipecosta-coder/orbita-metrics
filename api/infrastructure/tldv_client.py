"""TL;DV API client — fetches meetings, transcripts, and highlights."""

import os
import logging
from typing import Optional

import requests

from api.config import TLDV_API_KEY_VAR

logger = logging.getLogger(__name__)

BASE_URL = "https://pasta.tldv.io/v1alpha1"


class TldvApiError(Exception):
    """Raised when TL;DV API returns an error."""


def _get_api_key() -> str:
    key = os.environ.get(TLDV_API_KEY_VAR)
    if not key:
        raise TldvApiError(
            f"Environment variable '{TLDV_API_KEY_VAR}' is not set."
        )
    return key


def _headers() -> dict:
    return {
        "x-api-key": _get_api_key(),
        "Accept": "application/json",
    }


def get_meeting(meeting_id: str) -> dict:
    """Fetch a single meeting by ID."""
    resp = requests.get(
        f"{BASE_URL}/meetings/{meeting_id}",
        headers=_headers(),
        timeout=15,
    )
    if resp.status_code != 200:
        raise TldvApiError(f"GET meeting {meeting_id} failed: {resp.status_code} {resp.text}")
    return resp.json()


def get_transcript(meeting_id: str) -> Optional[dict]:
    """Fetch transcript for a meeting. Returns None if not ready yet."""
    resp = requests.get(
        f"{BASE_URL}/meetings/{meeting_id}/transcript",
        headers=_headers(),
        timeout=15,
    )
    if resp.status_code == 404:
        return None
    if resp.status_code != 200:
        raise TldvApiError(f"GET transcript {meeting_id} failed: {resp.status_code} {resp.text}")
    return resp.json()


def get_highlights(meeting_id: str) -> Optional[dict]:
    """Fetch highlights/notes for a meeting. Returns None if not ready yet."""
    resp = requests.get(
        f"{BASE_URL}/meetings/{meeting_id}/highlights",
        headers=_headers(),
        timeout=15,
    )
    if resp.status_code == 404:
        return None
    if resp.status_code != 200:
        raise TldvApiError(f"GET highlights {meeting_id} failed: {resp.status_code} {resp.text}")
    return resp.json()


def list_meetings(limit: int = 10, page: int = 1) -> dict:
    """List recent meetings (paginated). API max page size = 100.

    Returns: {page, pageSize, pages, total, results: [...]}
    """
    resp = requests.get(
        f"{BASE_URL}/meetings",
        headers=_headers(),
        params={"limit": min(limit, 100), "page": page},
        timeout=15,
    )
    if resp.status_code != 200:
        raise TldvApiError(f"GET meetings failed: {resp.status_code} {resp.text}")
    return resp.json()
