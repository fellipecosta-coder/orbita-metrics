// Registro único das fontes de dados do Órbita Metrics — a "carta de fontes".
//
// Decisão do PO (2026-06-21): o produto foca em 3 fontes CANÔNICAS; as demais
// ficam SECUNDÁRIAS — mantidas e funcionais, mas NÃO autoritativas para número
// canônico, e rotuladas como tal na UI (via <SourceBadge>). Ver docs/FONTES.md.
//
// Esta é a fonte-da-verdade machine-readable: a UI lê daqui para rotular, e o doc
// FONTES.md explica a política. Mantenha os dois em sincronia.

export type SourceStatus = "canônica" | "secundária"

export interface SourceDef {
  key: string
  label: string
  canonical: boolean
  status: SourceStatus
  /** O que a fonte alimenta no produto. */
  papel: string
}

export const SOURCES = {
  // ── Canônicas (verdade para número canônico) ──────────────────────────
  slack_vendas: {
    key: "slack_vendas",
    label: "Slack · #novas-vendas",
    canonical: true,
    status: "canônica",
    papel: "Vendas novas comerciais (realtime)",
  },
  cs_hub: {
    key: "cs_hub",
    label: "Hub da CS (Trilha)",
    canonical: true,
    status: "canônica",
    papel: "Renovações, ascensões, carteira, health",
  },
  sheets: {
    key: "sheets",
    label: "Google Sheets (Datalake)",
    canonical: true,
    status: "canônica",
    papel: "Leads, agendamentos, vendas históricas",
  },
  // ── Secundárias (mantidas, não autoritativas) ─────────────────────────
  zoho: {
    key: "zoho",
    label: "Zoho CRM",
    canonical: false,
    status: "secundária",
    papel: "closer_id/sdr_id e pipeline (enriquecimento; closer canônico vem do nome)",
  },
  eventos: {
    key: "eventos",
    label: "Órbita Eventos (Guru)",
    canonical: false,
    status: "secundária",
    papel: "Ingressos B2C — no faturamento global por decisão do PO, mas rotulado",
  },
  orbitaforms: {
    key: "orbitaforms",
    label: "ORBITAFORMS",
    canonical: false,
    status: "secundária",
    papel: "NPS, CSAT, checkup, vozes (satisfação do Produto)",
  },
} as const satisfies Record<string, SourceDef>

export type SourceKey = keyof typeof SOURCES

export function isCanonical(key: SourceKey): boolean {
  return SOURCES[key].canonical
}
