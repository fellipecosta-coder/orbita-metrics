"""Env config pro FastAPI."""
from __future__ import annotations

import os

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()

# Cache Upstash (REST API, sem TCP — ideal pra serverless)
# Criar em https://console.upstash.com/redis → copiar UPSTASH_REDIS_REST_URL + TOKEN
UPSTASH_REDIS_REST_URL = os.environ.get("UPSTASH_REDIS_REST_URL", "").strip()
UPSTASH_REDIS_REST_TOKEN = os.environ.get("UPSTASH_REDIS_REST_TOKEN", "").strip()

# TTL default por tipo de payload (segundos). Override por endpoint quando precisar.
CACHE_TTL_METRICS = int(os.environ.get("CACHE_TTL_METRICS", "300"))  # 5min
CACHE_TTL_LONG = int(os.environ.get("CACHE_TTL_LONG", "1800"))       # 30min

# Filtros obrigatórios de receita (do glossário Órbita — não negociáveis)
RECEITA_WHERE_BASE = "assinatura = 'Assinado' AND ano != 1899"
