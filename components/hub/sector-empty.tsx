"use client"

import { AlertCircle, RefreshCw } from "lucide-react"

interface Props {
  sector: string
  error: string | null
  onRetry?: () => void
}

const SECTOR_LABEL: Record<string, string> = {
  marketing: "Marketing",
  rh: "RH",
  produto: "Produto",
  eventos: "Eventos",
  comercial: "Comercial",
}

export function SectorEmpty({ sector, error, onRetry }: Props) {
  const label = SECTOR_LABEL[sector] ?? sector

  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.06] bg-white/[0.04]">
        <AlertCircle className="h-4 w-4 text-zinc-500" aria-hidden="true" />
      </div>
      <p className="text-[14px] text-zinc-300">Dados de {label} indisponiveis</p>
      {error && (
        <p className="mt-1 max-w-md text-[12px] text-zinc-600">{error}</p>
      )}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 inline-flex items-center gap-1.5 rounded-md border border-white/[0.06] bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Tentar novamente
        </button>
      )}
    </div>
  )
}
