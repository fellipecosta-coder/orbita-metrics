// Empty/error state padronizado.
// Antes: variações inline border-dashed white/[0.06], white/[0.08], rose-500/30...

import { cn } from "@/lib/utils"

type Tone = "muted" | "error"
type Size = "inline" | "block"

interface EmptyStateProps {
  children: React.ReactNode
  tone?: Tone
  size?: Size
  icon?: React.ReactNode
  className?: string
}

const toneClass: Record<Tone, string> = {
  muted: "border-white/[0.06] bg-transparent text-zinc-500",
  error: "border-rose-500/30 bg-rose-500/10 text-rose-300",
}

const sizeClass: Record<Size, string> = {
  inline: "px-3 py-3 text-[11px]",
  block: "p-8 text-center text-[12px]",
}

export function EmptyState({
  children,
  tone = "muted",
  size = "block",
  icon,
  className,
}: EmptyStateProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={cn(
        "rounded-md border border-dashed",
        toneClass[tone],
        sizeClass[size],
        className,
      )}
    >
      {icon ? (
        <div className="mb-2 flex items-center justify-center text-current/70">{icon}</div>
      ) : null}
      {children}
    </div>
  )
}
