"""FastAPI app — endpoints rápidos pra dashboard Órbita Metrics v3.

Estrutura: cada route module em api/_fastapi/routes/*.py é montado abaixo
com prefix /api/v2. O entry serverless (api/v2.py) importa `app` daqui.

Por que `prefix=/api/v2`: o Vercel roteia `/api/v2.*` pra função `api/v2.py`,
mas o ASGI por dentro precisa enxergar o path COMPLETO pra rotear certo —
por isso o prefix bate.
"""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .routes import aquisicao, events, faturamento, forecast, health, marketing, metrics, receita, temporal, visao_global, webhooks

app = FastAPI(
    title="Órbita Metrics — FastAPI",
    version="2.0.0",
    docs_url="/api/v2/docs",
    openapi_url="/api/v2/openapi.json",
    redoc_url=None,
)

# CORS — Next.js no mesmo domínio chama via fetch relativo; mantém aberto
# por enquanto pra facilitar testes via curl/Postman do exterior.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PREFIX = "/api/v2"
app.include_router(health.router, prefix=PREFIX, tags=["health"])
app.include_router(aquisicao.router, prefix=PREFIX, tags=["aquisicao"])
app.include_router(marketing.router, prefix=PREFIX, tags=["marketing"])
app.include_router(forecast.router, prefix=PREFIX, tags=["forecast"])
app.include_router(events.router, prefix=PREFIX, tags=["events"])
app.include_router(metrics.router, prefix=PREFIX, tags=["metrics"])
app.include_router(receita.router, prefix=PREFIX, tags=["receita"])
app.include_router(faturamento.router, prefix=PREFIX, tags=["faturamento"])
app.include_router(temporal.router, prefix=PREFIX, tags=["temporal"])
app.include_router(visao_global.router, prefix=PREFIX, tags=["visao-global"])
# Webhooks consolidados (cal/tldv/umbler) — SEM prefix: paths absolutos /api/*_webhook,
# roteados pra esta função via rewrite no vercel.json. Antes eram 3 funções separadas.
app.include_router(webhooks.router, tags=["webhooks"])


@app.get(PREFIX)
async def root():
    return {
        "service": "orbita-metrics-fastapi",
        "version": "2.0.0",
        "endpoints": [
            f"GET {PREFIX}/health",
            f"GET {PREFIX}/aquisicao-global?periodo=mtd",
            f"GET {PREFIX}/marketing?periodo=mtd",
            f"GET {PREFIX}/forecast?metric=receita_total&horizon_days=30",
            f"GET {PREFIX}/events?start_date=2026-05-01&end_date=2026-05-31",
            f"GET {PREFIX}/receita-live",
            f"GET {PREFIX}/visao-global",
            f"GET {PREFIX}/faturamento?periodo=mtd&lente=categoria",
            f"GET {PREFIX}/temporal/series?grao=mes&atalho=ytd&dims=categoria,natureza",
            f"GET {PREFIX}/docs",
        ],
    }
