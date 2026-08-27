"use client"

/**
 * DepartmentGrid — port fiel do layout inicial (aja_metrics/frontend/src/app/page.tsx).
 * FeaturedCard "Aquisicao Global" + grid de 6 cards de departamento.
 */

import {
  Megaphone,
  Users,
  Ticket,
  Package,
  Wallet,
  ArrowRight,
  ExternalLink,
  TrendingUp,
} from "lucide-react"
import { useCardSpotlight } from "@/hooks/use-card-spotlight"

type DepartmentStatus = "active" | "coming-soon" | "planned"
type DeptId =
  | "aquisicao-global"
  | "comercial"
  | "marketing"
  | "eventos"
  | "produto"
  | "financeiro"
  | "rh"  // mantido no tipo p/ uso futuro mas não exposto no grid

interface Department {
  id: DeptId
  title: string
  description: string
  icon: React.ElementType
  status: DepartmentStatus
  color: string
  accentRgb: string
}

const FEATURED: Department = {
  id: "aquisicao-global",
  title: "Aquisicao Global",
  description:
    "Receita consolidada do Grupo Órbita · Comercial, Produto e Eventos em uma visao executiva",
  icon: TrendingUp,
  status: "active",
  color: "cyan",
  accentRgb: "34, 211, 238",
}

const DEPARTMENTS: Department[] = [
  {
    id: "comercial",
    title: "Comercial",
    description: "Vendas, renovações, reuniões e performance da equipe",
    icon: Users,
    status: "active",
    color: "blue",
    accentRgb: "59, 130, 246",
  },
  {
    id: "marketing",
    title: "Marketing",
    description:
      "Funil de aquisição · campanhas · origem dos leads (pago × orgânico)",
    icon: Megaphone,
    status: "planned",
    color: "violet",
    accentRgb: "168, 85, 247",
  },
  {
    id: "produto",
    title: "Produto",
    description:
      "Renovações, ascensões e performance da equipe de Customer Success",
    icon: Package,
    status: "planned",
    color: "emerald",
    accentRgb: "16, 185, 129",
  },
  {
    id: "eventos",
    title: "Eventos",
    description: "Compradores, ingressos e receita por evento, categoria e origem",
    icon: Ticket,
    status: "planned",
    color: "amber",
    accentRgb: "245, 158, 11",
  },
  {
    id: "financeiro",
    title: "Financeiro",
    description: "DRE, fluxo de caixa e margens do grupo",
    icon: Wallet,
    status: "planned",
    color: "gray",
    accentRgb: "113, 113, 122",
  },
]

const COLOR_TOKENS: Record<string, { icon: string; cta: string }> = {
  cyan: { icon: "text-cyan-400", cta: "text-cyan-400" },
  blue: { icon: "text-blue-400", cta: "text-blue-400" },
  rose: { icon: "text-rose-400", cta: "text-rose-400" },
  violet: { icon: "text-violet-400", cta: "text-violet-400" },
  amber: { icon: "text-amber-400", cta: "text-amber-400" },
  emerald: { icon: "text-emerald-400", cta: "text-emerald-400" },
  gray: { icon: "text-zinc-500", cta: "text-zinc-500" },
}

interface Props {
  onSelectDept: (id: DeptId) => void
  /**
   * Mapa opcional de id -> URL externa. Quando definido, o card vira link
   * em vez de chamar onSelectDept (usado pra apontar pros modulos do
   * aja_metrics em outra origem).
   */
  externalUrls?: Partial<Record<DeptId, string>>
}

export function DepartmentGrid({ onSelectDept, externalUrls }: Props) {
  return (
    <>
      <div className="mb-5 sm:mb-6">
        <FeaturedCard
          dept={FEATURED}
          externalHref={externalUrls?.[FEATURED.id]}
          onClick={() => onSelectDept(FEATURED.id)}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
        {DEPARTMENTS.map((dept, i) => (
          <DepartmentCard
            key={dept.id}
            dept={dept}
            index={i}
            externalHref={externalUrls?.[dept.id]}
            onClick={() => onSelectDept(dept.id)}
          />
        ))}
      </div>
    </>
  )
}

// ── Featured Card (Aquisicao Global — destaque executivo) ────────────

function FeaturedCard({
  dept,
  onClick,
  externalHref,
}: {
  dept: Department
  onClick: () => void
  externalHref?: string
}) {
  const c = COLOR_TOKENS[dept.color] || COLOR_TOKENS.gray
  const Icon = dept.icon
  const { ref, onMouseMove } = useCardSpotlight<HTMLDivElement>()

  const inner = (
    <div
      ref={ref}
      onMouseMove={onMouseMove}
      className="hero-enter group relative cursor-pointer overflow-hidden rounded-2xl border border-white/[0.1] bg-gradient-to-br from-white/[0.04] to-white/[0.01] p-7 backdrop-blur-sm transition-all duration-300 hover:from-white/[0.06] hover:to-white/[0.02] sm:p-9"
    >
      <div
        className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(700px circle at var(--card-mouse-x, 50%) var(--card-mouse-y, 50%), rgba(${dept.accentRgb}, 0.18), transparent 45%)`,
        }}
      />
      <div
        className="absolute left-0 right-0 top-0 h-px"
        style={{
          background: `linear-gradient(90deg, transparent, rgba(${dept.accentRgb}, 0.5), transparent)`,
        }}
      />

      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <div
            className={`flex-shrink-0 rounded-xl bg-white/[0.04] p-3 ${c.icon} transition-transform duration-300 group-hover:scale-110`}
          >
            <Icon className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex items-center gap-2.5">
              <h3 className="text-[20px] font-semibold tracking-tight text-white">
                {dept.title}
              </h3>
              <span
                className="rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em]"
                style={{
                  color: `rgb(${dept.accentRgb})`,
                  background: `rgba(${dept.accentRgb}, 0.1)`,
                  border: `1px solid rgba(${dept.accentRgb}, 0.25)`,
                }}
              >
                Visao executiva
              </span>
            </div>
            <p className="text-[14.5px] leading-relaxed text-zinc-400">
              {dept.description}
            </p>
          </div>
        </div>

        <div
          className={`flex flex-shrink-0 items-center gap-1.5 text-[14px] font-medium ${c.cta} transition-all duration-300 group-hover:gap-2.5`}
        >
          Acessar
          {externalHref ? <ExternalLink className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
        </div>
      </div>
    </div>
  )

  if (externalHref) {
    return (
      <a
        href={externalHref}
        target="_blank"
        rel="noopener noreferrer"
        className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
      >
        {inner}
      </a>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full appearance-none border-0 bg-transparent p-0 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
    >
      {inner}
    </button>
  )
}

// ── Department Card ──────────────────────────────────────────────────

function DepartmentCard({
  dept,
  index,
  onClick,
  externalHref,
}: {
  dept: Department
  index: number
  onClick: () => void
  externalHref?: string
}) {
  const c = COLOR_TOKENS[dept.color] || COLOR_TOKENS.gray
  const Icon = dept.icon
  const isActive = dept.status === "active"
  const { ref, onMouseMove } = useCardSpotlight<HTMLDivElement>()
  const animationDelay = `${index * 80}ms`

  if (isActive) {
    const inner = (
      <div
        ref={ref}
        onMouseMove={onMouseMove}
        className="card-enter group relative flex min-h-[200px] cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02] p-7 backdrop-blur-sm transition-all duration-300 hover:bg-white/[0.04] sm:p-8"
        style={{ animationDelay }}
      >
        <div
          className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          style={{
            background: `radial-gradient(500px circle at var(--card-mouse-x, 50%) var(--card-mouse-y, 50%), rgba(${dept.accentRgb}, 0.18), transparent 40%)`,
          }}
        />

        <div className="relative flex flex-1 flex-col">
          <div className="flex items-center">
            <div
              className={`rounded-lg bg-white/[0.04] p-2 ${c.icon} transition-transform duration-300 group-hover:scale-110`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <h3 className="ml-3 text-[18px] font-semibold tracking-tight text-white">
              {dept.title}
            </h3>
          </div>
          <p className="mt-4 flex-1 text-[14.5px] leading-relaxed text-zinc-400">
            {dept.description}
          </p>
          <div
            className={`mt-6 flex items-center justify-end gap-1.5 text-[14px] font-medium ${c.cta} transition-all duration-300 group-hover:gap-2.5`}
          >
            Acessar
            {externalHref ? <ExternalLink className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
          </div>
        </div>
      </div>
    )

    if (externalHref) {
      return (
        <a
          href={externalHref}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          {inner}
        </a>
      )
    }
    return (
      <button
        type="button"
        onClick={onClick}
        className="block w-full appearance-none border-0 bg-transparent p-0 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
      >
        {inner}
      </button>
    )
  }

  // coming-soon / planned
  const opacity = dept.status === "planned" ? "opacity-25" : "opacity-50"
  const statusLabel = dept.status === "planned" ? "Planejado" : "Em breve"

  return (
    <div
      className={`card-enter flex min-h-[200px] cursor-default flex-col rounded-2xl border border-white/[0.04] bg-white/[0.01] p-7 sm:p-8 ${opacity}`}
      style={{ animationDelay }}
    >
      <div className="flex items-center">
        <div className="rounded-lg bg-white/[0.03] p-2 text-zinc-500">
          <Icon className="h-5 w-5" />
        </div>
        <h3 className="ml-3 text-[18px] font-medium tracking-tight text-zinc-400">
          {dept.title}
        </h3>
      </div>
      <p className="mt-4 flex-1 text-[14.5px] leading-relaxed text-zinc-500">
        {dept.description}
      </p>
      <div className="mt-6 flex items-center justify-end text-[11px] uppercase tracking-[0.14em] text-zinc-600">
        {statusLabel}
      </div>
    </div>
  )
}
