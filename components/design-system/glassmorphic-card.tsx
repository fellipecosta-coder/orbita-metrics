"use client"

import { useRef } from "react"
import { cn } from "@/lib/utils"

interface GlassmorphicCardProps {
  children: React.ReactNode
  accentRgb?: string
  className?: string
  active?: boolean
  onClick?: () => void
}

export function GlassmorphicCard({
  children,
  accentRgb = "59, 130, 246",
  className,
  active = true,
  onClick,
}: GlassmorphicCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!cardRef.current || !active) return
    const rect = cardRef.current.getBoundingClientRect()
    cardRef.current.style.setProperty(
      "--card-mouse-x",
      `${e.clientX - rect.left}px`
    )
    cardRef.current.style.setProperty(
      "--card-mouse-y",
      `${e.clientY - rect.top}px`
    )
  }

  if (!active) {
    return (
      <div
        className={cn(
          "card-enter flex min-h-[200px] cursor-default flex-col rounded-2xl border border-white/[0.04] bg-white/[0.01] p-7 sm:p-8",
          className
        )}
      >
        {children}
      </div>
    )
  }

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onClick={onClick}
      className={cn(
        "card-enter group relative flex min-h-[200px] cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02] p-7 backdrop-blur-sm transition-all duration-300 hover:bg-white/[0.04] sm:p-8",
        className
      )}
    >
      <div
        className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(500px circle at var(--card-mouse-x, 50%) var(--card-mouse-y, 50%), rgba(${accentRgb}, 0.18), transparent 40%)`,
        }}
      />
      <div className="relative flex flex-1 flex-col">{children}</div>
    </div>
  )
}
