"use client"

import { fmtNum } from "@/lib/format"

interface Props {
  ads: number
  org: number
  variant?: "compact" | "expanded"
}

const PAGO = "rgb(168, 85, 247)"
const ORG = "rgb(161, 161, 170)"

export function AquisicaoSplit({ ads, org, variant = "compact" }: Props) {
  const total = ads + org

  if (total === 0) {
    return (
      <p
        className={
          variant === "compact"
            ? "mt-3 text-[10.5px] text-zinc-600"
            : "mt-4 text-[12px] text-zinc-500"
        }
      >
        Sem leads no periodo
      </p>
    )
  }

  const adsPct = (ads / total) * 100
  const orgPct = 100 - adsPct

  if (variant === "expanded") {
    return (
      <div className="mt-2">
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.04]">
          {ads > 0 && (
            <div
              className="transition-all"
              style={{ width: `${adsPct}%`, background: PAGO, opacity: 0.7 }}
            />
          )}
          {org > 0 && (
            <div
              className="transition-all"
              style={{ width: `${orgPct}%`, background: ORG, opacity: 0.5 }}
            />
          )}
        </div>
        <div className="mt-3 flex items-center justify-between text-[12px]">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: PAGO, opacity: 0.7 }}
            />
            <span className="text-zinc-300">Pago</span>
            <span className="tabular-nums text-zinc-500">
              {fmtNum(ads)} ({adsPct.toFixed(adsPct < 10 ? 1 : 0)}%)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: ORG, opacity: 0.5 }}
            />
            <span className="text-zinc-300">Organico</span>
            <span className="tabular-nums text-zinc-500">
              {fmtNum(org)} ({orgPct.toFixed(orgPct < 10 ? 1 : 0)}%)
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-4">
      <div className="flex h-1 w-full overflow-hidden rounded-full bg-white/[0.04]">
        {ads > 0 && (
          <div style={{ width: `${adsPct}%`, background: PAGO, opacity: 0.7 }} />
        )}
        {org > 0 && (
          <div style={{ width: `${orgPct}%`, background: ORG, opacity: 0.5 }} />
        )}
      </div>
      <div className="mt-2 flex items-center gap-3 text-[10.5px] text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: PAGO, opacity: 0.7 }}
          />
          <span className="tabular-nums">Pago {adsPct.toFixed(0)}%</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: ORG, opacity: 0.5 }}
          />
          <span className="tabular-nums">Organico {orgPct.toFixed(0)}%</span>
        </span>
      </div>
    </div>
  )
}
