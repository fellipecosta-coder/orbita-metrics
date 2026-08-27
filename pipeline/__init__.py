"""Pipeline — ETL pre-computation cluster.

Arquitetura inspirada em Celery + FastAPI:
- extract.py: busca TODOS os dados uma vez (E)
- transform.py: calcula TODAS as metricas (T)
- ml.py: modelos ML (forecast, segmentacao)
- store.py: persiste resultados pre-computados (L)
- config.py: single source of truth para metas/aliases
"""
