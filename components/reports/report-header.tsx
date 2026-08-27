"use client"

import Image from "next/image"
import type { ReportType, ReportScope } from "./types"

interface Props {
  title: string
  range: string
  type: ReportType
  scope: ReportScope
}

export function ReportHeader({ title, range, type, scope }: Props) {
  const now = new Date().toLocaleDateString("pt-BR", {
    day: "numeric", month: "short", year: "numeric",
  })

  return (
    <div className="mb-6 flex items-start justify-between border-b border-white/[0.07] pb-5">
      <div>
        <div className="mb-2 flex items-center gap-2.5">
          <div className="relative h-7 w-7 overflow-hidden rounded-lg border border-white/[0.12]">
            <Image src="/orbita-emblem.svg" alt="Órbita" fill className="object-cover" />
          </div>
          <span
            className="text-[13px] font-bold"
            style={{
              background: "linear-gradient(180deg,#f4f4f5,#9ca3af)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            Órbita Metrics
          </span>
        </div>
        <h1 className="text-[22px] font-extrabold tracking-tight text-zinc-50">{title}</h1>
        <p className="mt-1.5 text-[12px] text-zinc-500">{range}</p>
      </div>
      <div className="text-right">
        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Gerado em</div>
        <div className="mt-1 text-[12px] text-zinc-300">{now}</div>
        <div className="mt-2 flex justify-end gap-1.5">
          <span
            className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
            style={{
              color: type === "Semanal" ? "#a5b4fc" : "#34d399",
              background: type === "Semanal" ? "rgba(99,102,241,.12)" : "rgba(52,211,153,.1)",
              border: type === "Semanal" ? "1px solid rgba(99,102,241,.3)" : "1px solid rgba(52,211,153,.25)",
            }}
          >
            {type}
          </span>
          <span
            className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
            style={{
              color: scope === "Comercial" ? "#60a5fa" : "#34d399",
              background: scope === "Comercial" ? "rgba(96,165,250,.12)" : "rgba(52,211,153,.1)",
              border: scope === "Comercial" ? "1px solid rgba(96,165,250,.3)" : "1px solid rgba(52,211,153,.25)",
            }}
          >
            {scope}
          </span>
        </div>
      </div>
    </div>
  )
}
