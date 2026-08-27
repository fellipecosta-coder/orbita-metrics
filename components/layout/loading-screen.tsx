// Loading screen padronizado: top progress bar animada + skeleton opcional.
// Usado pelos `loading.tsx` das rotas (suspense boundary automatico do Next 15).

import { cn } from "@/lib/utils"

interface LoadingScreenProps {
  /** Layout do skeleton dentro do main. Default: stack de 3 retângulos. */
  variant?: "default" | "hub" | "dashboard" | "chat"
  /** Mensagem exibida abaixo da barra (sem nada por padrão — barra já indica). */
  message?: string
}

export function LoadingScreen({ variant = "default", message }: LoadingScreenProps) {
  return (
    <div className="relative min-h-screen">
      {/* Top progress bar — animação CSS infinita sem deps */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-transparent"
        role="status"
        aria-label="Carregando página"
      >
        <div className="h-full w-1/3 animate-[loading-slide_1.4s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-emerald-400/80 to-transparent" />
      </div>

      <style>{`
        @keyframes loading-slide {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(400%); }
        }
      `}</style>

      <div className="mx-auto max-w-5xl px-6 py-10 sm:px-8 sm:py-14">
        {variant === "hub" && <HubSkeleton />}
        {variant === "dashboard" && <DashboardSkeleton />}
        {variant === "chat" && <ChatSkeleton />}
        {variant === "default" && <DefaultSkeleton />}

        {message && (
          <p className="mt-6 text-center text-[12px] text-zinc-600" aria-live="polite">
            {message}
          </p>
        )}
      </div>
    </div>
  )
}

const Bar = ({ className }: { className?: string }) => (
  <div className={cn("animate-pulse rounded bg-white/[0.04]", className)} />
)

function DefaultSkeleton() {
  return (
    <div className="space-y-4">
      <Bar className="h-4 w-32" />
      <Bar className="h-10 w-72" />
      <Bar className="h-32 w-full" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Bar className="h-24" />
        <Bar className="h-24" />
        <Bar className="h-24" />
      </div>
    </div>
  )
}

function HubSkeleton() {
  return (
    <>
      {/* Greeting */}
      <div className="mb-10 space-y-3">
        <Bar className="h-3 w-48" />
        <Bar className="h-10 w-72" />
      </div>

      {/* Hero "em construção" placeholder */}
      <section className="rounded-3xl border border-dashed border-emerald-500/15 bg-gradient-to-br from-emerald-500/[0.04] via-transparent to-cyan-500/[0.02] p-10 sm:p-14">
        <div className="flex items-center justify-between gap-3">
          <Bar className="h-3 w-32" />
          <Bar className="h-5 w-24 rounded-full" />
        </div>
        <div className="mt-8 flex flex-col items-center gap-3">
          <Bar className="h-12 w-12 rounded-full" />
          <Bar className="h-3 w-80" />
          <Bar className="h-3 w-64" />
        </div>
      </section>

      {/* 4 atalhos */}
      <section className="mt-10">
        <Bar className="mb-4 h-3 w-32" />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Bar key={i} className="h-14" />
          ))}
        </div>
      </section>
    </>
  )
}

function DashboardSkeleton() {
  return (
    <>
      {/* PageHeader (breadcrumb) */}
      <div className="mb-6 flex items-center gap-3">
        <Bar className="h-3 w-10" />
        <Bar className="h-3 w-24" />
      </div>

      {/* Hero (Montante Total + 4 KPIs) */}
      <div className="rounded-2xl border border-emerald-500/15 bg-gradient-to-br from-emerald-500/[0.06] via-transparent to-transparent p-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.3fr,1px,1fr]">
          <div className="space-y-3">
            <Bar className="h-3 w-40" />
            <Bar className="h-16 w-72" />
            <Bar className="h-3 w-56" />
          </div>
          <div className="hidden bg-white/[0.06] lg:block" />
          <div className="grid grid-cols-2 gap-x-6 gap-y-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Bar className="h-2.5 w-24" />
                <Bar className="h-7 w-20" />
                <Bar className="h-2.5 w-32" />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-7 space-y-2 border-t border-white/[0.06] pt-5">
          <Bar className="h-2 w-full" />
          <Bar className="h-2.5 w-1/3" />
        </div>
      </div>

      {/* 3 cards de categoria */}
      <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Bar key={i} className="h-40" />
        ))}
      </div>

      {/* 3 BarRanking */}
      <div className="mt-8 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Bar key={i} className="h-72" />
        ))}
      </div>
    </>
  )
}

function ChatSkeleton() {
  return (
    <div className="space-y-6">
      <Bar className="h-4 w-24" />
      <Bar className="h-10 w-80" />
      <Bar className="h-12 w-full max-w-3xl rounded-3xl" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Bar key={i} className="h-28" />
        ))}
      </div>
    </div>
  )
}
