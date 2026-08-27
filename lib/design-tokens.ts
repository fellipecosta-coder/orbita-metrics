export type DepartmentStatus = "active" | "coming-soon" | "planned"

export interface Department {
  id: string
  title: string
  description: string
  icon: string
  status: DepartmentStatus
  href: string
  external?: boolean
  color: string
  accentRgb: string
}

export const COLOR_TOKENS: Record<
  string,
  { icon: string; cta: string }
> = {
  cyan: { icon: "text-cyan-400", cta: "text-cyan-400" },
  blue: { icon: "text-blue-400", cta: "text-blue-400" },
  rose: { icon: "text-rose-400", cta: "text-rose-400" },
  violet: { icon: "text-violet-400", cta: "text-violet-400" },
  amber: { icon: "text-amber-400", cta: "text-amber-400" },
  emerald: { icon: "text-emerald-400", cta: "text-emerald-400" },
  gray: { icon: "text-zinc-500", cta: "text-zinc-500" },
}

export const DEPARTMENTS: Department[] = [
  {
    id: "comercial",
    title: "Comercial",
    description: "Vendas, renovacoes e performance da equipe comercial",
    icon: "Users",
    status: "active",
    href: "/comercial",
    color: "blue",
    accentRgb: "59, 130, 246",
  },
  {
    id: "rh",
    title: "RH",
    description: "Headcount, turnover e movimentacao de pessoas",
    icon: "UserCog",
    status: "active",
    href: "/rh",
    color: "rose",
    accentRgb: "244, 63, 94",
  },
  {
    id: "marketing",
    title: "Marketing",
    description: "Leads, campanhas e custo de aquisicao por canal",
    icon: "Megaphone",
    status: "coming-soon",
    href: "#",
    color: "violet",
    accentRgb: "168, 85, 247",
  },
  {
    id: "eventos",
    title: "Eventos",
    description: "Ingressos, receita e comparecimento por evento",
    icon: "Ticket",
    status: "coming-soon",
    href: "#",
    color: "amber",
    accentRgb: "245, 158, 11",
  },
  {
    id: "produto",
    title: "Produto",
    description: "Base ativa, churn e retencao das trilhas",
    icon: "Package",
    status: "coming-soon",
    href: "#",
    color: "emerald",
    accentRgb: "16, 185, 129",
  },
  {
    id: "financeiro",
    title: "Financeiro",
    description: "DRE, fluxo de caixa e margens do grupo",
    icon: "Wallet",
    status: "planned",
    href: "#",
    color: "gray",
    accentRgb: "113, 113, 122",
  },
]

export const FEATURED: Department = {
  id: "executivo",
  title: "Visao Executiva",
  description:
    "Receita consolidada do Grupo Órbita · Comercial, Produto e Eventos em uma visao executiva",
  icon: "TrendingUp",
  status: "active",
  href: "/executivo",
  color: "cyan",
  accentRgb: "34, 211, 238",
}
