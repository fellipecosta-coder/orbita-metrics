"use client"

// Categorias estratégicas de perguntas pra gestão.
// Empty state do chat — agrupado por intenção (Receita, Time, Projeção, Diagnóstico).

import {
  DollarSign,
  Users,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
} from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

interface Category {
  id: string
  title: string
  icon: React.ElementType
  accentRgb: string
  questions: string[]
}

const CATEGORIES: Category[] = [
  {
    id: "receita",
    title: "Receita & Meta",
    icon: DollarSign,
    accentRgb: "34, 211, 238", // cyan
    questions: [
      "Como está a meta do mês? Quanto falta?",
      "Qual o run-rate necessário por closer/dia útil?",
      "Cash Collected vs Faturamento — temos gap recorrência preocupante?",
      "Vamos bater Q2? Forecast 90d + drivers",
    ],
  },
  {
    id: "time",
    title: "Time & Performance",
    icon: Users,
    accentRgb: "139, 92, 246", // violet
    questions: [
      "Quem é o top closer da semana e por quê?",
      "Algum SDR puxando a conversão pra baixo?",
      "Concentração de receita — bus-factor preocupa?",
      "Qual closer tem mais agendamentos pendentes?",
    ],
  },
  {
    id: "projecao",
    title: "Projeção & Pipeline",
    icon: TrendingUp,
    accentRgb: "16, 185, 129", // emerald
    questions: [
      "Pipeline + agendamentos próximos 15d sustentam a meta?",
      "Cohorts de renovação parados que viram churn?",
      "Onde o ticket médio está sendo puxado pra baixo?",
      "Forecast 30d Prophet vs realizado — desvio relevante?",
    ],
  },
  {
    id: "diagnostico",
    title: "Diagnóstico & Risco",
    icon: AlertTriangle,
    accentRgb: "245, 158, 11", // amber
    questions: [
      "O que mudou desde ontem? Anomalias detectadas?",
      "Por que a taxa de no-show subiu/caiu?",
      "Funil tem gargalo? Onde leads qualificados estão presos?",
      "Decisões dos últimos 30 dias que afetam o mês corrente?",
    ],
  },
]

interface Props {
  onSelect: (question: string) => void
}

export function SuggestedQuestions({ onSelect }: Props) {
  return (
    <div className="space-y-4">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
        O que você quer entender?
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {CATEGORIES.map((c) => (
          <CategoryCard key={c.id} category={c} onSelect={onSelect} />
        ))}
      </div>
    </div>
  )
}

function CategoryCard({
  category,
  onSelect,
}: {
  category: Category
  onSelect: (q: string) => void
}) {
  const Icon = category.icon
  return (
    <Card className="group relative overflow-hidden transition-all hover:ring-foreground/15">
      <div
        className="pointer-events-none absolute -inset-px opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(420px circle at top right, rgba(${category.accentRgb}, 0.10), transparent 65%)`,
        }}
      />
      <CardContent className="relative">
        <div className="mb-3.5 flex items-center gap-2.5">
          <div
            className="flex size-8 items-center justify-center rounded-xl"
            style={{
              backgroundColor: `rgba(${category.accentRgb}, 0.14)`,
              color: `rgb(${category.accentRgb})`,
            }}
          >
            <Icon className="h-4 w-4" />
          </div>
          <h3 className="font-heading text-[13.5px] font-semibold text-foreground">
            {category.title}
          </h3>
        </div>
        <ul className="space-y-0.5">
          {category.questions.map((q) => (
            <li key={q}>
              <button
                onClick={() => onSelect(q)}
                className={cn(
                  "group/q flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left text-[12.5px] leading-snug text-muted-foreground transition-all",
                  "hover:bg-foreground/[0.04] hover:text-foreground"
                )}
              >
                <ArrowUpRight className="mt-0.5 size-3 shrink-0 text-muted-foreground/40 transition-colors group-hover/q:text-foreground/80" />
                <span>{q}</span>
              </button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
