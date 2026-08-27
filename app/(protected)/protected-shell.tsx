"use client"

import { PageTransition } from "@/components/layout/page-transition"
import { AppSidebar } from "@/components/layout/app-sidebar"
import { CalendarProvider } from "@/contexts/calendar-context"

export function ProtectedShell({ children }: { children: React.ReactNode }) {
  return (
    <CalendarProvider>
      <div className="flex h-screen bg-background text-foreground">
        <AppSidebar />
        <PageTransition scroller className="flex-1 overflow-y-auto">
          {children}
        </PageTransition>
      </div>
    </CalendarProvider>
  )
}
