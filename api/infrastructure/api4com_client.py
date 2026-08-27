"""API4COM REST client — voice call history."""

import json
import os
import time
from datetime import datetime, timezone

import requests


class Api4comAuthError(Exception):
    pass


class Api4comAPIError(Exception):
    def __init__(self, message, status_code=None, response=None):
        super().__init__(message)
        self.status_code = status_code
        self.response = response


class Api4comClient:
    """
    API4COM client (voice).

    Required env:
        API4COM_TOKEN — access token (header `Authorization: <token>`, sem prefixo Bearer)

    Reference: https://developers.api4com.com/operations/Call.find__get_calls.html
    """

    BASE_URL = "https://api.api4com.com/api/v1"

    def __init__(self, token=None):
        self._token = token or os.getenv("API4COM_TOKEN")
        if not self._token:
            raise Api4comAuthError("API4COM_TOKEN não definido no ambiente.")

    def _headers(self):
        return {"Authorization": self._token, "Content-Type": "application/json"}

    def _request_with_retry(self, url, params, max_retries=3):
        for attempt in range(max_retries):
            try:
                resp = requests.get(url, headers=self._headers(), params=params, timeout=30)
            except (requests.ConnectionError, requests.Timeout):
                time.sleep(2.0 * (attempt + 1))
                continue
            if resp.status_code == 429:
                time.sleep(1.0 * (attempt + 1))
                continue
            if resp.status_code in (502, 503, 504):
                time.sleep(2.0)
                continue
            return resp
        raise Api4comAPIError(f"Max retries ({max_retries}) exceeded for {url}")

    def list_calls(self, started_gte=None, started_lte=None, page_size=200):
        """
        Itera todas as chamadas no intervalo, paginando até esgotar.

        started_gte / started_lte: datetime (UTC) ou ISO string com sufixo Z.
        Yields dicts {id, started_at, ended_at, duration, hangup_cause,
                       call_type, from, to, email, first_name, last_name,
                       record_url, minute_price, call_price, metadata, ...}.
        """
        where = {}
        if started_gte is not None and started_lte is not None:
            where["started_at"] = {"between": [_to_iso(started_gte), _to_iso(started_lte)]}
        elif started_gte is not None:
            where["started_at"] = {"gte": _to_iso(started_gte)}
        elif started_lte is not None:
            where["started_at"] = {"lte": _to_iso(started_lte)}

        filter_obj = {"limit": page_size, "order": "started_at DESC"}
        if where:
            filter_obj["where"] = where

        url = f"{self.BASE_URL}/calls"
        page = 1
        while True:
            params = {"page": page, "filter": json.dumps(filter_obj, separators=(",", ":"))}
            resp = self._request_with_retry(url, params)
            if resp.status_code >= 400:
                try:
                    body = resp.json()
                except Exception:
                    body = {"raw": resp.text}
                raise Api4comAPIError(
                    f"API4COM error {resp.status_code}: {body}",
                    status_code=resp.status_code,
                    response=body,
                )

            payload = resp.json()
            data = payload.get("data") or []
            for call in data:
                yield call

            meta = payload.get("meta") or {}
            next_page = meta.get("nextPage")
            if not next_page or not data:
                break
            page = next_page


def _to_iso(value):
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    return str(value)
