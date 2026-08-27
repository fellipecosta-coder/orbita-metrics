"use client"

/**
 * Daily Control Panel — Controle diario em tempo real.
 * Mostra: leads de hoje, contato SDR, respostas, por SDR, por score.
 */

import { useState, useEffect } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { useCounter } from "@/hooks/use-counter"

function SL({ children }: { children: string }) {
  return <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-3">{children}</p>
}

function Num({ value }: { value: number }) {
  const animated = useCounter(value)
  return <>{animated}</>
}

export function DailyControlPanel() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch("/api/daily_control")
      .then(r => {
        if (!r.ok || !r.headers.get("content-type")?.includes("json")) {
          throw new Error("not json")
        }
        return r.json()
      })
      .then(d => { setData(d); setLoading(false) })
      .catch(() => { setData(null); setLoading(false) })
  }, [])

  if (loading) return (
    <Card><CardContent className="p-5">
      <SL>Controle Diario — Carregando...</SL>
      <div className="skeleton h-60 rounded-lg" />
    </CardContent></Card>
  )

  if (!data?.available) return null

  const c = data.consolidado || {}
  const sdrs = data.by_sdr || {}

  return (
    <div className="space-y-4">
      {/* Header */}
      <Card className="border-[#3b82f6]/20">
        <CardContent className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-2 h-2 rounded-full bg-[#3b82f6] animate-pulse" />
            <SL>{`Controle Diario — ${data.hoje} · ${data.hora}`}</SL>
          </div>

          {/* KPIs do dia */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-4">
            <MiniKPI label="Leads Hoje" value={data.leads_hoje_validos} sub={`${data.leads_hoje_total} total · ${data.semi_desq} semi desq`} />
            <MiniKPI label="Contato SDR" value={c.contato_sdr || 0} sub={`${c.pct_contato || 0}% dos leads`} />
            <MiniKPI label="Responderam" value={c.responderam || 0} sub={`${c.pct_resp || 0}% dos leads`} />
            <MiniKPI label="S/ Contato" value={c.sem_contato || 0} color="#dc2626" />
            {data.umbler_available && (
              <>
                <MiniKPI label="Atend. Anteriores" value={c.atendidos_anterior || 0} sub={`${c.resp_anterior || 0} responderam`} />
                <MiniKPI label="Total Dia" value={c.total_atendimentos || 0} sub={`${c.total_respostas || 0} respostas`} />
              </>
            )}
          </div>

          {data.umbler_available && (
            <p className="text-[10px] text-muted-foreground">
              Chats abril: {data.chats_abril} · Criados hoje: {data.chats_hoje}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Por SDR */}
      {Object.entries(sdrs).map(([sdr, s]: [string, any]) => {
        if (s.leads_hoje === 0 && s.atendidos_anterior === 0) return null
        return (
          <Card key={sdr}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-[13px] font-semibold">{sdr}</p>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {s.total_atendimentos} atend. · {s.total_respostas} resp.
                </span>
              </div>

              {/* Metricas */}
              {s.leads_hoje > 0 && (
                <div className="grid grid-cols-4 gap-2 mb-3">
                  <div>
                    <p className="text-lg font-bold tabular-nums">{s.leads_hoje}</p>
                    <p className="text-[9px] text-muted-foreground">Leads hoje</p>
                  </div>
                  <div>
                    <p className="text-lg font-bold tabular-nums" style={{ color: s.contato_sdr > 0 ? "#16a34a" : "#dc2626" }}>
                      {s.contato_sdr}
                    </p>
                    <p className="text-[9px] text-muted-foreground">Contato SDR</p>
                  </div>
                  <div>
                    <p className="text-lg font-bold tabular-nums">{s.responderam}</p>
                    <p className="text-[9px] text-muted-foreground">Responderam</p>
                  </div>
                  <div>
                    <p className="text-lg font-bold tabular-nums" style={{ color: s.sem_contato > 0 ? "#dc2626" : "#16a34a" }}>
                      {s.sem_contato}
                    </p>
                    <p className="text-[9px] text-muted-foreground">S/ Contato</p>
                  </div>
                </div>
              )}

              {/* Score breakdown */}
              {Object.entries(s.scores || {}).map(([score, sc]: [string, any]) => (
                <p key={score} className="text-[11px] text-muted-foreground">
                  {score}: {sc.total} → contato {sc.contato} · resp {sc.resp}
                </p>
              ))}

              {/* Sem contato */}
              {s.sem_contato_nomes?.length > 0 && (
                <div className="mt-2">
                  <p className="text-[10px] text-signal-danger font-semibold mb-1">Sem contato ({s.sem_contato}):</p>
                  {s.sem_contato_nomes.map((n: string, i: number) => (
                    <p key={i} className="text-[10px] text-muted-foreground ml-2">• {n}</p>
                  ))}
                </div>
              )}

              {/* Atendidos anteriores */}
              {s.atendidos_anterior > 0 && (
                <div className="mt-2 pt-2 border-t border-border/30">
                  <p className="text-[10px] text-muted-foreground">
                    Atendidos hoje (entrada anterior): {s.atendidos_anterior} · Responderam: {s.resp_anterior}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

function MiniKPI({ label, value, sub, color }: { label: string; value: number; sub?: string; color?: string }) {
  return (
    <div>
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-xl font-bold font-heading tabular-nums" style={color ? { color } : undefined}>
        <Num value={value} />
      </p>
      {sub && <p className="text-[9px] text-muted-foreground">{sub}</p>}
    </div>
  )
}
