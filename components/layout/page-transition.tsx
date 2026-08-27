"use client"

import { usePathname } from "next/navigation"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { cn } from "@/lib/utils"

const EASE = [0.16, 1, 0.3, 1] as const
const DURATION = 0.25

interface PageTransitionProps {
  children: React.ReactNode
  className?: string
  as?: "main" | "div"
  /** Marca este elemento como scroll container — herda scrollbar custom,
   * scroll-behavior smooth e overscroll-contain via [data-scroller] em globals.css. */
  scroller?: boolean
}

export function PageTransition({
  children,
  className,
  as = "main",
  scroller = false,
}: PageTransitionProps) {
  const pathname = usePathname()
  const reduce = useReducedMotion()

  const MotionTag = as === "main" ? motion.main : motion.div
  const scrollerAttr = scroller ? { "data-scroller": "" } : {}

  return (
    <AnimatePresence mode="wait" initial={false}>
      <MotionTag
        key={pathname}
        {...scrollerAttr}
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
        transition={{ duration: DURATION, ease: EASE }}
        className={cn(className)}
      >
        {children}
      </MotionTag>
    </AnimatePresence>
  )
}
