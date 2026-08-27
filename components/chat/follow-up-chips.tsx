// Chips de follow-up — sugestões clicáveis no final de respostas tipadas.
// Click envia a sugestão como se o user tivesse digitado.

import { ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"

interface FollowUpChipsProps {
  suggestions: string[]
  onSelect: (q: string) => void
  disabled?: boolean
}

export function FollowUpChips({ suggestions, onSelect, disabled }: FollowUpChipsProps) {
  if (suggestions.length === 0) return null
  return (
    <div className="mt-4">
      <p className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
        <ArrowRight className="size-3" /> Vá mais fundo
      </p>
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((s, i) => (
          <button
            key={i}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(s)}
            className={cn(
              "group inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/60 px-3 py-1.5 text-[12px] text-foreground/85 transition-all",
              "hover:border-primary/40 hover:bg-primary/[0.06] hover:text-foreground hover:shadow-sm hover:shadow-primary/10",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              "disabled:cursor-not-allowed disabled:opacity-50",
              "animate-[fadeInUp_0.35s_ease-out_backwards]",
            )}
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <span className="truncate">{s}</span>
            <ArrowRight className="size-3 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
          </button>
        ))}
      </div>

      <style>{`
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  )
}
