"""Zoho CRM HTTP client with OAuth2 auto-refresh."""

import os
import time
import requests

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

_DATA_CENTERS = {
    "com": "https://www.zohoapis.com",
    "eu":  "https://www.zohoapis.eu",
    "in":  "https://www.zohoapis.in",
    "au":  "https://www.zohoapis.com.au",
    "jp":  "https://www.zohoapis.jp",
    "ca":  "https://www.zohoapis.ca",
}

_TOKEN_URLS = {
    "com": "https://accounts.zoho.com/oauth/v2/token",
    "eu":  "https://accounts.zoho.eu/oauth/v2/token",
    "in":  "https://accounts.zoho.in/oauth/v2/token",
    "au":  "https://accounts.zoho.com.au/oauth/v2/token",
    "jp":  "https://accounts.zoho.jp/oauth/v2/token",
    "ca":  "https://accounts.zohocloud.ca/oauth/v2/token",
}


class ZohoAuthError(Exception):
    pass


class ZohoAPIError(Exception):
    def __init__(self, message: str, status_code: int = None, response: dict = None):
        super().__init__(message)
        self.status_code = status_code
        self.response = response


# ---------------------------------------------------------------------------
# Client
# ---------------------------------------------------------------------------

class ZohoClient:
    """
    Base Zoho CRM API client.

    Required environment variables:
        ZOHO_CLIENT_ID       — OAuth2 client ID
        ZOHO_CLIENT_SECRET   — OAuth2 client secret
        ZOHO_REFRESH_TOKEN   — long-lived refresh token
        ZOHO_DATA_CENTER     — data center region: com (default), eu, in, au, jp, ca
    """

    def __init__(self):
        self._client_id     = self._require_env("ZOHO_CLIENT_ID")
        self._client_secret = self._require_env("ZOHO_CLIENT_SECRET")
        self._refresh_token = self._require_env("ZOHO_REFRESH_TOKEN")
        self._dc            = os.getenv("ZOHO_DATA_CENTER", "com").lower()

        if self._dc not in _DATA_CENTERS:
            raise ZohoAuthError(
                f"ZOHO_DATA_CENTER '{self._dc}' invalido. "
                f"Use um de: {', '.join(_DATA_CENTERS)}"
            )

        self._base_url   = _DATA_CENTERS[self._dc] + "/crm/v7"
        self._token_url  = _TOKEN_URLS[self._dc]

        self._access_token: str | None = None
        self._token_expires_at: float  = 0.0

    # ------------------------------------------------------------------
    # Auth
    # ------------------------------------------------------------------

    def _require_env(self, var: str) -> str:
        value = os.getenv(var)
        if not value:
            raise ZohoAuthError(
                f"Variavel de ambiente obrigatoria nao definida: {var}"
            )
        return value

    def _get_access_token(self) -> str:
        """Return a valid access token, refreshing if needed."""
        if self._access_token and time.time() < self._token_expires_at - 60:
            return self._access_token

        resp = requests.post(
            self._token_url,
            params={
                "grant_type":    "refresh_token",
                "client_id":     self._client_id,
                "client_secret": self._client_secret,
                "refresh_token": self._refresh_token,
            },
            timeout=15,
        )

        if resp.status_code != 200:
            raise ZohoAuthError(
                f"Falha ao renovar access token: {resp.status_code} — {resp.text}"
            )

        data = resp.json()
        if "access_token" not in data:
            raise ZohoAuthError(f"Resposta inesperada do token endpoint: {data}")

        self._access_token       = data["access_token"]
        expires_in               = int(data.get("expires_in", 3600))
        self._token_expires_at   = time.time() + expires_in
        return self._access_token

    def _headers(self) -> dict:
        return {
            "Authorization": f"Zoho-oauthtoken {self._get_access_token()}",
            "Content-Type":  "application/json",
        }

    # ------------------------------------------------------------------
    # HTTP helpers
    # ------------------------------------------------------------------

    def _handle_response(self, resp: requests.Response) -> dict:
        if resp.status_code == 204:
            return {}
        try:
            data = resp.json()
        except Exception:
            data = {"raw": resp.text}

        if resp.status_code >= 400:
            raise ZohoAPIError(
                f"Zoho API error {resp.status_code}: {data}",
                status_code=resp.status_code,
                response=data,
            )
        return data

    def get(self, endpoint: str, params: dict = None) -> dict:
        resp = requests.get(
            f"{self._base_url}/{endpoint}",
            headers=self._headers(),
            params=params or {},
            timeout=30,
        )
        return self._handle_response(resp)

    def post(self, endpoint: str, payload: dict) -> dict:
        resp = requests.post(
            f"{self._base_url}/{endpoint}",
            headers=self._headers(),
            json=payload,
            timeout=30,
        )
        return self._handle_response(resp)

    def put(self, endpoint: str, payload: dict) -> dict:
        resp = requests.put(
            f"{self._base_url}/{endpoint}",
            headers=self._headers(),
            json=payload,
            timeout=30,
        )
        return self._handle_response(resp)

    def patch(self, endpoint: str, payload: dict) -> dict:
        resp = requests.patch(
            f"{self._base_url}/{endpoint}",
            headers=self._headers(),
            json=payload,
            timeout=30,
        )
        return self._handle_response(resp)

    def delete(self, endpoint: str, params: dict = None) -> dict:
        resp = requests.delete(
            f"{self._base_url}/{endpoint}",
            headers=self._headers(),
            params=params or {},
            timeout=30,
        )
        return self._handle_response(resp)
