"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import type { CalendarContext } from "@/lib/calendar"

const Ctx = createContext<CalendarContext | null>(null)

export function CalendarProvider({ children }: { children: ReactNode }) {
  const [cal, setCal] = useState<CalendarContext | null>(null)

  useEffect(() => {
    fetch("/api/calendar")
      .then((r) => r.ok ? r.json() : null)
      .then((data) => { if (data) setCal(data) })
      .catch(() => {})

    // Revalida a cada 5 min (muda quando passa da meia-noite)
    const id = setInterval(() => {
      fetch("/api/calendar")
        .then((r) => r.ok ? r.json() : null)
        .then((data) => { if (data) setCal(data) })
        .catch(() => {})
    }, 5 * 60 * 1000)

    return () => clearInterval(id)
  }, [])

  return <Ctx.Provider value={cal}>{children}</Ctx.Provider>
}

export function useCalendarContext(): CalendarContext | null {
  return useContext(Ctx)
}
