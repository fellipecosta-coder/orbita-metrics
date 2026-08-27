"use client"

import { useCallback, useRef } from "react"

export function useCardSpotlight<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null)

  const onMouseMove = useCallback((e: React.MouseEvent<T>) => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    el.style.setProperty("--card-mouse-x", `${e.clientX - rect.left}px`)
    el.style.setProperty("--card-mouse-y", `${e.clientY - rect.top}px`)
  }, [])

  return { ref, onMouseMove }
}
