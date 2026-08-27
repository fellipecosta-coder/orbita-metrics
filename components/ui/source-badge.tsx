import { SOURCES, type SourceKey } from "@/lib/sources"
import { cn } from "@/lib/utils"

// Rótulo de fonte de dados. Fontes SECUNDÁRIAS (Zoho, Órbita Eventos, ORBITAFORMS)
// ganham um pill âmbar discreto "<label> · secundária"; fontes canônicas não
// renderizam nada (não precisam de rótulo). Lê de lib/sources.ts. Ver docs/FONTES.md.
export function SourceBadge({
  source,
  className,
}: {
  source: SourceKey
  className?: string
}) {
  const s = SOURCES[source]
  if (s.canonical) return null
  return (
    <span
      title={`Fonte secundária · ${s.papel}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-amber-500/20 bg-amber-500/[0.06] px-2 py-0.5 text-[10px] font-medium text-amber-400/90",
        className,
      )}
    >
      {s.label} · secundária
    </span>
  )
}
