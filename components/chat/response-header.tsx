// Cabeçalho de resposta tipada — ícone + label do tipo + TL;DR destacado.
// Aparece no topo de mensagens do assistant quando o parser detecta header.

import {
  Hash,
  BarChart3,
  GitCompareArrows,
  BookOpen,
  AlertTriangle,
  ListOrdered,
  MessageSquare,
} from "lucide-react"
import { type ResponseKind, KIND_META } from "@/lib/chat/response-types"
import { cn } from "@/lib/utils"

const ICON_MAP = {
  Hash,
  BarChart3,
  GitCompareArrows,
  BookOpen,
  AlertTriangle,
  ListOrdered,
  MessageSquare,
} as const

interface ResponseHeaderProps {
  kind: ResponseKind
  tldr: string | null
}

export function ResponseHeader({ kind, tldr }: ResponseHeaderProps) {
  const meta = KIND_META[kind]
  const Icon = (ICON_MAP[meta.icon as keyof typeof ICON_MAP] ?? MessageSquare) as React.ElementType
  const hasTldr = !!tldr

  return (
    <div className="mb-3 overflow-hidden rounded-2xl border border-border/40 bg-gradient-to-br from-card/80 via-card/60 to-transparent backdrop-blur-sm">
      {/* Linha de cor sutil no topo, define o tipo visualmente */}
      <div
        className="h-0.5 w-full"
        style={{
          background: `linear-gradient(to right, rgba(${meta.rgb}, 0.6), transparent)`,
        }}
        aria-hidden
      />

      <div className="flex items-start gap-3 px-4 py-3">
        {/* Badge com ícone e cor do tipo */}
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{
            backgroundColor: `rgba(${meta.rgb}, 0.12)`,
            color: `rgb(${meta.rgb})`,
            boxShadow: `inset 0 0 0 1px rgba(${meta.rgb}, 0.18)`,
          }}
        >
          <Icon className="size-4" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="text-[10px] font-semibold uppercase tracking-[0.18em]"
              style={{ color: `rgb(${meta.rgb})` }}
            >
              {meta.label}
            </span>
          </div>
          {hasTldr && (
            <p className={cn("mt-1 text-[14px] font-medium leading-snug text-foreground")}>
              {tldr}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
