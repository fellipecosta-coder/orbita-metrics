"use client"

import { useState, useEffect, useMemo } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Search,
  Bell,
  Home,
  MessageSquare,
  TrendingUp,
  LineChart,
  Megaphone,
  Sparkles,
  FileBarChart2,
  Settings,
  HelpCircle,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ThemeToggle } from "@/components/theme-toggle"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { useCalendar } from "@/hooks/use-calendar"

interface NavItem {
  label: string
  href: string
  icon: React.ElementType
  badgeCount?: number
}

// Itens ativos. Produto/RH/Financeiro seguem em construcao — saem da sidebar
// global ate ganharem conteudo. Eventos voltou ao nav em 2026-06-08 (ganhou
// conteudo: pagina FC09+Mansao do redesign), entre Marketing e Reports.
const PRIMARY: NavItem[] = [
  { label: "Hub", href: "/hub", icon: Home },
  { label: "Chat", href: "/chat", icon: MessageSquare },
  { label: "Aquisição", href: "/aquisicao-global", icon: TrendingUp },
  { label: "Comercial", href: "/comercial", icon: LineChart },
  { label: "Marketing", href: "/marketing", icon: Megaphone },
  { label: "Eventos", href: "/eventos", icon: Sparkles },
  { label: "Reports", href: "/reports", icon: FileBarChart2 },
]

const ADMIN_ROLES = new Set(["admin", "director", "revops"])

interface User {
  email?: string | null
  nome?: string | null
  apelido?: string | null
  avatar?: string | null
  role?: string | null
}

export function AppSidebar() {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)
  const cal = useCalendar()

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/me")
        if (r.ok) {
          const j = await r.json()
          if (j?.user) {
            setUser({
              email: j.user.email,
              nome: j.user.nome,
              apelido: j.user.apelido,
              role: j.user.role,
            })
          }
        }
      } catch {
        /* dev mode */
      }
      try {
        const supabase = createClient()
        const {
          data: { user: sbUser },
        } = await supabase.auth.getUser()
        if (sbUser?.user_metadata?.avatar_url) {
          setUser((cur) => ({
            ...(cur ?? {}),
            avatar: sbUser.user_metadata.avatar_url,
          }))
        }
      } catch {
        /* silent */
      }
    })()
  }, [])

  const isActive = (href: string) =>
    pathname === href || (href !== "/hub" && pathname.startsWith(href))

  const items = useMemo(() => {
    const list = [...PRIMARY]
    if (user?.role && ADMIN_ROLES.has(user.role)) {
      list.push({ label: "Admin", href: "/admin", icon: Shield })
    }
    return list
  }, [user?.role])

  async function handleLogout() {
    setLoggingOut(true)
    try {
      const supabase = createClient()
      await supabase.auth.signOut()
    } catch {
      /* dev mode */
    }
    window.location.href = "/login"
  }

  const displayName =
    user?.apelido || user?.nome || user?.email?.split("@")[0] || "Usuário"
  const initial = displayName.charAt(0).toUpperCase()

  return (
    <aside
      className={cn(
        "flex h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200",
        collapsed ? "w-[68px]" : "w-[260px]"
      )}
    >
      {/* Logo + collapse */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Link
          href="/hub"
          className={cn("flex items-center gap-2.5", collapsed && "justify-center w-full")}
        >
          <Image
            src="/orbita-emblem.svg"
            alt="Órbita"
            width={26}
            height={26}
            className="rounded-md shrink-0 border border-white/[0.12]"
            priority
          />
          {!collapsed && (
            <span
              className="font-heading text-[15px] font-semibold tracking-tight"
              style={{
                background: "linear-gradient(180deg,#f4f4f5,#9ca3af)",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              Órbita Metrics
            </span>
          )}
        </Link>
        {!collapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setCollapsed(true)}
                aria-label="Recolher sidebar"
              >
                <PanelLeftClose className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Recolher</TooltipContent>
          </Tooltip>
        )}
      </div>

      {collapsed && (
        <div className="px-2 pb-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setCollapsed(false)}
                aria-label="Expandir sidebar"
                className="w-full"
              >
                <PanelLeftOpen className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Expandir</TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Search + Notification */}
      {!collapsed && (
        <div className="space-y-1 px-2 pb-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className={cn(
                  "flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-[13px] text-muted-foreground transition-colors",
                  "hover:bg-sidebar-accent/60"
                )}
              >
                <Search className="size-4 shrink-0" />
                <span className="flex-1 text-left">Buscar</span>
                <kbd className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  ⌘K
                </kbd>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Em breve</TooltipContent>
          </Tooltip>
          <button
            type="button"
            className={cn(
              "flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-[13px] text-muted-foreground transition-colors",
              "hover:bg-sidebar-accent/60"
            )}
          >
            <Bell className="size-4 shrink-0" />
            <span className="flex-1 text-left">Notificações</span>
          </button>
        </div>
      )}

      {/* Primary nav */}
      <nav className="flex-1 overflow-y-auto px-2 pt-3">
        <ul className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon
            const active = isActive(item.href)
            const link = (
              <Link
                href={item.href}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-2xl px-3 py-2 text-[13.5px] font-medium transition-all",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[0_0_0_1px_rgba(99,102,241,0.18),0_4px_12px_-4px_rgba(99,102,241,0.28)]"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                  collapsed && "justify-center px-0"
                )}
              >
                {active && !collapsed && (
                  <span
                    aria-hidden
                    className="absolute -left-0.5 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-gradient-to-b from-cyan-400 via-indigo-500 to-fuchsia-500"
                  />
                )}
                <Icon
                  className={cn(
                    "size-4 shrink-0 transition-colors",
                    active &&
                      "text-sidebar-primary drop-shadow-[0_0_4px_rgba(99,102,241,0.55)]"
                  )}
                />
                {!collapsed && <span>{item.label}</span>}
                {!collapsed && item.badgeCount && item.badgeCount > 0 && (
                  <Badge
                    variant="destructive"
                    className="ml-auto h-5 min-w-5 rounded-full px-1.5 text-[10px]"
                  >
                    {item.badgeCount}
                  </Badge>
                )}
              </Link>
            )
            return (
              <li key={item.href}>
                {collapsed ? (
                  <Tooltip>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right">{item.label}</TooltipContent>
                  </Tooltip>
                ) : (
                  link
                )}
              </li>
            )
          })}
        </ul>
      </nav>

      {/* ── Calendário ── */}
      {cal && (
        <div className={cn("border-t border-sidebar-border px-2 py-2", collapsed ? "flex justify-center" : "")}>
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex h-8 w-8 flex-col items-center justify-center rounded-lg bg-white/[0.04] text-center cursor-default">
                  <span className="text-[9px] font-semibold uppercase text-zinc-500 leading-none">{cal.month_name_short}</span>
                  <span className="text-[14px] font-bold tabular-nums text-zinc-200 leading-none mt-0.5">{cal.day_of_month}</span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="right" className="max-w-[200px]">
                <p className="font-semibold capitalize">{cal.weekday}, {cal.day_of_month} de {cal.month_name}</p>
                <p className="text-xs text-muted-foreground mt-0.5">Dia {cal.days_elapsed}/{cal.days_in_month} · {cal.business_days_remaining} d.u. restantes</p>
                {cal.next_event && <p className="text-xs mt-1">{cal.next_event.emoji} {cal.next_event.name} em {cal.next_event.days_away}d</p>}
              </TooltipContent>
            </Tooltip>
          ) : (
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5 space-y-2">
              {/* Data */}
              <div className="flex items-baseline justify-between">
                <span className="text-[12px] font-semibold text-zinc-200 capitalize">{cal.weekday_short}, {cal.day_of_month} {cal.month_name_short}.</span>
                {!cal.is_business_day && (
                  <span className="text-[9px] font-semibold uppercase tracking-wide text-amber-500">não útil</span>
                )}
              </div>
              {/* Dias úteis */}
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-[9.5px] uppercase tracking-[0.12em] text-zinc-600">Dias úteis</span>
                  <span className="text-[9.5px] font-semibold tabular-nums text-zinc-500">
                    {cal.business_days_elapsed}/{cal.business_days_in_month} · {cal.business_days_remaining} rest.
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.05]">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{
                      width: `${cal.pct_business_elapsed}%`,
                      background: cal.pct_business_elapsed > 80 ? "#ef4444" : cal.pct_business_elapsed > 60 ? "#f59e0b" : "#3b82f6",
                    }}
                  />
                </div>
              </div>
              {/* Eventos de hoje */}
              {cal.today_events.length > 0 && (
                <div className="space-y-0.5">
                  {cal.today_events.map((ev) => (
                    <div key={ev.name} className="flex items-center gap-1.5">
                      <span className="text-[11px]">{ev.emoji}</span>
                      <span className="text-[10.5px] font-medium text-zinc-300">{ev.name}</span>
                    </div>
                  ))}
                </div>
              )}
              {/* Próximo evento */}
              {cal.today_events.length === 0 && cal.next_event && (
                <div className="flex items-center gap-1.5 text-zinc-600">
                  <span className="text-[11px]">{cal.next_event.emoji}</span>
                  <span className="text-[10px] truncate">{cal.next_event.name}</span>
                  <span className="ml-auto shrink-0 text-[9.5px] tabular-nums">em {cal.next_event.days_away}d</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom — Settings, Help, Theme toggle, User */}
      <div className="border-t border-sidebar-border px-2 pb-2 pt-2">
        <ul className="space-y-0.5">
          {!collapsed && (
            <>
              <li>
                <Link
                  href="/admin"
                  className="flex items-center gap-2.5 rounded-2xl px-3 py-2 text-[13.5px] font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                >
                  <Settings className="size-4 shrink-0" />
                  <span>Configurações</span>
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-[13.5px] font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                >
                  <HelpCircle className="size-4 shrink-0" />
                  <span>Ajuda</span>
                </button>
              </li>
            </>
          )}
        </ul>

        {/* Theme toggle */}
        <div className={cn("mt-2 flex items-center gap-1", collapsed ? "justify-center" : "justify-between px-2")}>
          {!collapsed && (
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Tema
            </span>
          )}
          <ThemeToggle />
        </div>

        {/* User profile */}
        <div
          className={cn(
            "mt-2 flex items-center gap-2.5 rounded-2xl border border-sidebar-border bg-sidebar-accent/30 p-2",
            collapsed && "border-0 bg-transparent p-1 justify-center"
          )}
        >
          <Avatar size="sm" className="shrink-0">
            {user?.avatar && <AvatarImage src={user.avatar} alt={displayName} />}
            <AvatarFallback className="bg-primary/15 text-[11px] font-medium text-primary">
              {initial}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-sidebar-foreground">
                  {displayName}
                </div>
                <div className="truncate text-[10.5px] text-muted-foreground">
                  {user?.email}
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={handleLogout}
                    disabled={loggingOut}
                    aria-label="Sair"
                    className="shrink-0"
                  >
                    <LogOut className="size-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Sair</TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
      </div>
    </aside>
  )
}
