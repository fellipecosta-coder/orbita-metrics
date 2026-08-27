/**
 * Server-side data fetching com cache de 15 min.
 *
 * Arquitetura:
 *   Browser → Next.js SSR (app/page.tsx server component)
 *            → fetch("/api/dashboard_data", { next: { revalidate: 900 } })
 *            → Vercel Data Cache (15 min TTL)
 *            → Python API (Google Sheets)
 *
 * Com isso:
 * - Primeiro acesso: SSR busca dados, cacheia no Vercel Edge
 * - Proximos 15 min: servido do cache (0ms de latencia no Sheets)
 * - Apos 15 min: revalida em background (ISR/stale-while-revalidate)
 * - Filtros: continuam client-side (CSR) para interatividade
 *
 * Ganho: de ~4s (3x Google Sheets API + OAuth) para ~50ms (cache hit)
 */

import type { DashboardData } from "./types"
import { CACHE_TTL_SECONDS } from "./config"

const API_BASE = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : "http://localhost:3000"

/**
 * Busca dados do dashboard com cache ISR.
 * Usar em Server Components para SSR inicial.
 */
export async function fetchDashboardSSR(
  period = "month",
  year?: number,
  month?: number,
): Promise<DashboardData | null> {
  const now = new Date()
  const params = new URLSearchParams({
    period,
    year: String(year ?? now.getFullYear()),
    month: String(month ?? now.getMonth() + 1),
  })

  try {
    const res = await fetch(`${API_BASE}/api/dashboard_data?${params}`, {
      next: { revalidate: CACHE_TTL_SECONDS }, // ISR: revalida a cada 15 min
    })
    if (!res.ok) return null
    return res.json()
  } catch {
    return null
  }
}

/**
 * Diagrama de cache (para documentacao):
 *
 * ┌──────────┐     ┌──────────────┐     ┌─────────────┐     ┌──────────────┐
 * │ Browser  │────▶│ Next.js SSR  │────▶│ Vercel Cache │────▶│ Python API   │
 * │          │     │ (Edge/Node)  │     │ (15 min TTL) │     │ (Sheets API) │
 * └──────────┘     └──────────────┘     └─────────────┘     └──────────────┘
 *                    │                        │
 *                    │  cache HIT (< 15min)   │
 *                    │◀───────────────────────│
 *                    │  ~50ms                 │
 *                    │                        │
 *                    │  cache MISS (> 15min)  │
 *                    │────────────────────────▶│
 *                    │  revalida background   │ ──▶ Google Sheets (~3s)
 *                    │◀───────────────────────│
 *
 * Para filtros dinamicos (SDR, Closer, Produto):
 * - Dados completos cacheados no SSR
 * - Filtragem feita client-side (sem re-fetch)
 *
 * Futuro (Fase 2 do PRD):
 * - Substituir Google Sheets por PostgreSQL (AWS RDS)
 * - Redis como cache layer (sub-10ms)
 * - Eliminar latencia do Sheets completamente
 */
