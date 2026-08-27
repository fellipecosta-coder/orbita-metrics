"use client"

// useCalendar — usa o CalendarContext global (CalendarProvider) quando disponível.
// Fallback: fetch direto com cache in-memory para uso fora do ProtectedShell.

import { useCalendarContext } from "@/contexts/calendar-context"
import type { CalendarContext } from "@/lib/calendar"

export function useCalendar(): CalendarContext | null {
  return useCalendarContext()
}
