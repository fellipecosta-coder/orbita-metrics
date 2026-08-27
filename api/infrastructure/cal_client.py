"""Cal.com API client — fetches bookings and event types."""

import os
import logging
from typing import Optional

import requests

from api.config import CAL_API_KEY_VAR

logger = logging.getLogger(__name__)

BASE_URL = "https://api.cal.com/v2"


class CalApiError(Exception):
    """Raised when Cal.com API returns an error."""


def _get_api_key() -> str:
    key = os.environ.get(CAL_API_KEY_VAR)
    if not key:
        raise CalApiError(
            f"Environment variable '{CAL_API_KEY_VAR}' is not set."
        )
    return key


def _headers() -> dict:
    return {
        "Authorization": f"Bearer {_get_api_key()}",
        "Accept": "application/json",
    }


def get_booking(booking_id: int) -> Optional[dict]:
    """Fetch a single booking by ID."""
    resp = requests.get(
        f"{BASE_URL}/bookings/{booking_id}",
        headers=_headers(),
        timeout=15,
    )
    if resp.status_code == 404:
        return None
    if resp.status_code != 200:
        raise CalApiError(f"GET booking {booking_id} failed: {resp.status_code} {resp.text}")
    return resp.json().get("data", resp.json())


def list_bookings(take: int = 10, status: str = "upcoming") -> list[dict]:
    """List bookings with optional status filter."""
    resp = requests.get(
        f"{BASE_URL}/bookings",
        headers=_headers(),
        params={"take": take, "status": status},
        timeout=15,
    )
    if resp.status_code != 200:
        raise CalApiError(f"GET bookings failed: {resp.status_code} {resp.text}")
    data = resp.json().get("data", {})
    return data.get("bookings", [])
