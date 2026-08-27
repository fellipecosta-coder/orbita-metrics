"use client"

// CalendarBar — faixa de contexto de calendário real (BRT).
// Mostra: data, posição no mês, dias úteis, barras de progresso e eventos próximos.
// Fonte: CalendarProvider (montado no ProtectedShell). Nunca inventa dados.

import { useCalendar } from "@/hooks/use-calendar"

interface Props {
  className?: string
}

export function CalendarBar({ className = "" }: Props) {
  const cal = useCalendar()

  if (!cal) {
    return <div className={`h-[52px] animate-pulse rounded-xl bg-white/[0.02] ${className}`} />
  }

  const progressBiz = cal.pct_business_elapsed
  const progressMonth = cal.pct_month_elapsed

  return (
    <div
      className={`flex flex-wrap items-start gap-x-6 gap-y-3 rounded-xl border border-white/[0.06] px-5 py-3.5 ${className}`}
      style={{ background: "rgba(255,255,255,.018)" }}
    >
      {/* Data de hoje */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{cal.month_name_short}</p>
          <p className="text-[28px] font-bold tabular-nums leading-none text-zinc-100">{cal.day_of_month}</p>
          <p className="text-[10px] capitalize text-zinc-500 mt-0.5">{cal.weekday_short}</p>
        </div>
        <div className="h-10 w-px bg-white/[0.07]" />
        <div>
          <p className="text-[13px] font-semibold text-zinc-200 capitalize">{cal.weekday}, {cal.day_of_month} de {cal.month_name} de {cal.year}</p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Dia {cal.days_elapsed} de {cal.days_in_month} · {cal.days_remaining} dias restantes no mês
          </p>
          {!cal.is_business_day && (
            <span className="mt-1 inline-block rounded bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-amber-400">
              feriado / fim de semana
            </span>
          )}
        </div>
      </div>

      <div className="h-10 w-px shrink-0 bg-white/[0.07] hidden sm:block self-center" />

      {/* Dias úteis */}
      <div className="shrink-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-600">Dias úteis no mês</p>
        <p className="mt-1 text-[18px] font-bold tabular-nums text-zinc-200">
          {cal.business_days_elapsed}
          <span className="text-[13px] font-normal text-zinc-500"> / {cal.business_days_in_month}</span>
        </p>
        <p className="text-[10.5px] text-zinc-500">{cal.business_days_remaining} úteis restantes</p>
      </div>

      {/* Barras de progresso */}
      <div className="flex-1 min-w-[160px] space-y-2.5 self-center">
        <div>
          <div className="mb-1 flex justify-between">
            <span className="text-[9.5px] uppercase tracking-[0.12em] text-zinc-600">Mês corrido</span>
            <span className="text-[9.5px] font-semibold tabular-nums text-zinc-500">{progressMonth.toFixed(1)}%</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.05]">
            <div className="h-full rounded-full bg-zinc-500 transition-all duration-700" style={{ width: `${progressMonth}%` }} />
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between">
            <span className="text-[9.5px] uppercase tracking-[0.12em] text-zinc-600">Dias úteis</span>
            <span className="text-[9.5px] font-semibold tabular-nums text-zinc-500">{progressBiz.toFixed(1)}%</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.05]">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${progressBiz}%`,
                background: progressBiz > 80 ? "#ef4444" : progressBiz > 60 ? "#f59e0b" : "#3b82f6",
              }}
            />
          </div>
        </div>
      </div>

      {/* Eventos de hoje / próximo evento */}
      {(cal.today_events.length > 0 || cal.next_event) && (
        <>
          <div className="h-10 w-px shrink-0 bg-white/[0.07] hidden lg:block self-center" />
          <div className="shrink-0 space-y-1 self-center">
            {cal.today_events.length > 0 ? (
              <>
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-600">Hoje</p>
                {cal.today_events.map((ev) => (
                  <div key={ev.name} className="flex items-center gap-1.5">
                    <span className="text-[13px]">{ev.emoji}</span>
                    <span className="text-[11.5px] font-medium text-zinc-300">{ev.name}</span>
                  </div>
                ))}
              </>
            ) : cal.next_event ? (
              <>
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-600">Próximo</p>
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px]">{cal.next_event.emoji}</span>
                  <span className="text-[11.5px] font-medium text-zinc-300">{cal.next_event.name}</span>
                  <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[9.5px] tabular-nums text-zinc-500">em {cal.next_event.days_away}d</span>
                </div>
              </>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
