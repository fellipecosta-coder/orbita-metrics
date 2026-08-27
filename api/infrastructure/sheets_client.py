"""Google Sheets client — infrastructure layer.

Responsible for authentication and raw data retrieval.
Returns DataFrames with no business logic applied.
"""

import json
import os
import logging

import pandas as pd
import gspread
from oauth2client.service_account import ServiceAccountCredentials

from api.config import (
    GOOGLE_CREDENTIALS_VAR,
    SPREADSHEET_NAME,
    SHEET_LEADS,
    SHEET_APPOINTMENTS,
    SHEET_SALES,
)

logger = logging.getLogger(__name__)

SCOPES = [
    "https://spreadsheets.google.com/feeds",
    "https://www.googleapis.com/auth/drive",
]


class SheetsConnectionError(Exception):
    """Raised when Google Sheets connection fails."""


def _get_credentials() -> dict:
    raw = os.environ.get(GOOGLE_CREDENTIALS_VAR)
    if not raw:
        raise SheetsConnectionError(
            f"Environment variable '{GOOGLE_CREDENTIALS_VAR}' is not set."
        )
    return json.loads(raw)


def _worksheet_to_dataframe(sheet, worksheet_name: str) -> pd.DataFrame:
    try:
        values = sheet.worksheet(worksheet_name).get_all_values()
    except gspread.exceptions.WorksheetNotFound:
        logger.warning("Worksheet '%s' not found.", worksheet_name)
        return pd.DataFrame()

    if not values:
        return pd.DataFrame()

    return pd.DataFrame(values[1:], columns=values[0])


def fetch_all_sheets() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Connect to Google Sheets and return (leads, appointments, sales) DataFrames.

    Raises:
        SheetsConnectionError: When credentials are missing or connection fails.
    """
    try:
        creds_dict = _get_credentials()
        creds = ServiceAccountCredentials.from_json_keyfile_dict(creds_dict, SCOPES)
        client = gspread.authorize(creds)
        spreadsheet = client.open(SPREADSHEET_NAME)
    except SheetsConnectionError:
        raise
    except Exception as exc:
        raise SheetsConnectionError(f"Failed to connect: {exc}") from exc

    leads = _worksheet_to_dataframe(spreadsheet, SHEET_LEADS)
    appointments = _worksheet_to_dataframe(spreadsheet, SHEET_APPOINTMENTS)
    sales = _worksheet_to_dataframe(spreadsheet, SHEET_SALES)

    return leads, appointments, sales
