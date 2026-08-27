// Carrega definições de métricas dos YAMLs em /contexto/metricas/ com cache em memória.
//
// Em prod (Vercel serverless), o cache vive enquanto a instância estiver quente.
// Local dev: refresh sempre (sem cache) pra facilitar iteração.

import fs from "node:fs"
import path from "node:path"
import yaml from "js-yaml"
import type { MetricDefinition, MetricListItem } from "./types"

const CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutos (PRD §5.6)
const METRICS_DIR = path.join(process.cwd(), "contexto", "metricas")

interface Cache {
  loaded_at: number
  metrics: Map<string, MetricDefinition>
}

let cache: Cache | null = null

function _loadAll(): Cache {
  const entries: [string, MetricDefinition][] = []
  const files = fs.readdirSync(METRICS_DIR)
  for (const file of files) {
    if (!file.endsWith(".yaml") && !file.endsWith(".yml")) continue
    const full = path.join(METRICS_DIR, file)
    const raw = fs.readFileSync(full, "utf-8")
    const parsed = yaml.load(raw) as MetricDefinition
    if (!parsed?.metric) {
      console.warn(`[metrics/loader] arquivo ${file} sem campo 'metric' — pulando`)
      continue
    }
    entries.push([parsed.metric, parsed])
  }
  return {
    loaded_at: Date.now(),
    metrics: new Map(entries),
  }
}

function _ensureLoaded(): Cache {
  const now = Date.now()
  if (!cache || now - cache.loaded_at > CACHE_TTL_MS) {
    cache = _loadAll()
  }
  return cache
}

export function getMetric(name: string): MetricDefinition | undefined {
  return _ensureLoaded().metrics.get(name)
}

export function listMetrics(): MetricListItem[] {
  const c = _ensureLoaded()
  return Array.from(c.metrics.values()).map((m) => ({
    metric: m.metric,
    display_name: m.display_name,
    description: m.description,
    unit: m.unit,
    indicator_type: m.indicator_type,
    short_description: m.description.split("\n")[0].trim(),
  }))
}

export function getAllMetrics(): MetricDefinition[] {
  return Array.from(_ensureLoaded().metrics.values())
}

// Para tests/debug
export function invalidateCache() {
  cache = null
}
