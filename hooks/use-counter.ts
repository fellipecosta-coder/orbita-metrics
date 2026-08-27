"use client"

import { useState, useEffect, useRef } from "react"

/**
 * Anima um numero de 0 ate o valor alvo.
 * Ease-out cubico, 600ms. Zero deps externas.
 * Usa requestAnimationFrame — zero jank.
 *
 * @param target Valor final
 * @param duration Duracao em ms (default 600)
 * @returns Valor interpolado atual
 */
export function useCounter(target: number, duration = 600): number {
  const [value, setValue] = useState(0)
  const prevTarget = useRef(target)
  const startTime = useRef<number | null>(null)
  const rafId = useRef<number>(0)

  useEffect(() => {
    // Se o target nao mudou, nao reanimar
    if (prevTarget.current === target && value === target) return
    prevTarget.current = target

    const from = 0
    const diff = target - from

    startTime.current = null

    const tick = (timestamp: number) => {
      if (!startTime.current) startTime.current = timestamp
      const elapsed = timestamp - startTime.current
      const t = Math.min(elapsed / duration, 1)
      // Cubic ease-out: snappy, nao sluggish
      const eased = 1 - Math.pow(1 - t, 3)
      setValue(Math.round(from + diff * eased))

      if (t < 1) {
        rafId.current = requestAnimationFrame(tick)
      }
    }

    rafId.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId.current)
  }, [target, duration])

  return value
}
