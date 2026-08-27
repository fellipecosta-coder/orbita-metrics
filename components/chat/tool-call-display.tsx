"use client"

import { useState } from "react"
import { Wrench, ChevronRight, AlertTriangle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export interface ToolCall {
  name: string
  input: unknown
  output?: unknown
  error?: string
  duration_ms: number
}

const TOOL_LABELS: Record<string, string> = {
  get_metric: "Consultou métrica",
  list_metrics: "Listou métricas disponíveis",
  search_context: "Buscou contexto",
  get_events: "Buscou eventos",
  get_forecast: "Buscou forecast",
  simulate_scenario: "Simulou cenário",
  run_sql: "Executou SQL (fallback)",
  create_event: "Registrou evento",
  get_cs_metric: "Consultou CS",
  get_marketing_metric: "Consultou Marketing",
  get_sdr_metric: "Consultou SDR",
  get_aquisicao_global: "Consultou Aquisição",
}

function _formatInputSummary(name: string, input: unknown): string {
  if (typeof input !== "object" || !input) return ""
  const i = input as Record<string, unknown>
  switch (name) {
    case "get_metric": {
      const parts = [String(i.metric ?? "?"), String(i.period ?? "?")]
      if (Array.isArray(i.dimensions) && i.dimensions.length > 0) {
        parts.push(`por ${(i.dimensions as string[]).join(", ")}`)
      }
      if (i.comparison && i.comparison !== "none") {
        parts.push(String(i.comparison))
      }
      return parts.join(" · ")
    }
    case "search_context":
      return String(i.query ?? "")
    case "get_events":
      return `${i.start_date ?? "?"} → ${i.end_date ?? "?"}`
    case "create_event":
      return `${i.tipo ?? "?"} · ${i.titulo ?? "?"}`
    case "get_cs_metric":
      return String(i.category ?? "")
    case "get_marketing_metric":
    case "get_sdr_metric":
    case "get_aquisicao_global":
      return String(i.periodo ?? "mtd")
    default:
      return Object.keys(i).slice(0, 3).join(", ")
  }
}

export function ToolCallDisplay({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false)
  const label = TOOL_LABELS[call.name] ?? call.name
  const summary = _formatInputSummary(call.name, call.input)
  const errored = !!call.error

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl ring-1 transition-colors",
        errored
          ? "bg-destructive/[0.04] ring-destructive/20"
          : "bg-muted/40 ring-border/60 hover:bg-muted/60"
      )}
    >
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        aria-expanded={open}
      >
        <ChevronRight
          className={cn(
            "h-3 w-3 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90"
          )}
        />
        {errored ? (
          <AlertTriangle className="h-3 w-3 shrink-0 text-destructive" />
        ) : (
          <Wrench className="h-3 w-3 shrink-0 text-muted-foreground" />
        )}
        <span className="text-foreground/80">{label}</span>
        {summary && (
          <span className="truncate font-mono text-[11.5px] text-muted-foreground">
            · {summary}
          </span>
        )}
        <Badge
          variant="outline"
          className="ml-auto shrink-0 border-border/60 bg-transparent font-mono text-[10px] font-normal tabular-nums text-muted-foreground"
        >
          {call.duration_ms}ms
        </Badge>
      </button>
      {open && (
        <div className="border-t border-border/40 bg-background/40 px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
          <div className="mb-2">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground/60">
              input
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words text-foreground/80">
              {JSON.stringify(call.input, null, 2)}
            </pre>
          </div>
          {call.error ? (
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wider text-destructive">
                erro
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words text-destructive">
                {call.error}
              </pre>
            </div>
          ) : (
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground/60">
                output
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-foreground/80">
                {JSON.stringify(call.output, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
