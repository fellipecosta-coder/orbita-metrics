"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

const TABS = [
  { label: "Pautas comerciais", href: "/admin/pautas" },
  { label: "Metas", href: "/admin/metas" },
  { label: "Briefings", href: "/admin/briefings" },
  { label: "Chat telemetria", href: "/admin/chat-telemetria" },
  { label: "Memória", href: "/admin/memoria" },
]

export function AdminTabs({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <main className="view-enter mx-auto max-w-[1440px] px-8 py-6">
      <div className="mb-5 flex items-center gap-4">
        <span className="text-[12px] font-semibold tracking-tight text-zinc-200">Admin</span>
        <nav className="flex gap-0.5">
          {TABS.map((t) => {
            const active = pathname === t.href || pathname.startsWith(t.href + "/")
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`rounded px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] transition-colors ${
                  active
                    ? "bg-white/[0.08] font-semibold text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {t.label}
              </Link>
            )
          })}
        </nav>
      </div>
      {children}
    </main>
  )
}
