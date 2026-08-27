"""Vercel serverless function entry pro FastAPI.

Vercel detecta o symbol `app` (ASGI callable) automaticamente e adapta
internamente — não precisa Mangum nem handler explícito.

Tudo que é route real fica em _fastapi/ (underscore = ignorado pelo Vercel
como function autônoma).
"""
import sys
from pathlib import Path

# Add api/ to sys.path so we can import the underscore-prefixed package
# (Vercel runtime doesn't auto-add the function's directory).
sys.path.insert(0, str(Path(__file__).parent))

from _fastapi.main import app  # noqa: E402

# Vercel Python runtime picks up `app` (or `handler`) at module level.
__all__ = ["app"]
