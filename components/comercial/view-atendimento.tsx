"use client"

/**
 * Atendimento (Umbler Talk)
 * ─────────────────────────
 * Funil: Leads → Chat → 1ª Msg → SDR Manual → Lead Respondeu
 * Tempos: Criacao→1ªMsg, SDR→Resposta Lead
 * Por SDR: volume, taxa de resposta, tempos medios
 */

import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ProgressRing } from "@/components/comercial/progress-ring"
import { useCounter } from "@/hooks/use-counter"
import { DailyControlPanel } from "@/components/comercial/daily-control-panel"

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-4">
      {children}
    </p>
  )
}

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  const numVal = typeof value === "number" ? value : 0
  const animated = useCounter(numVal)
  return (
    <Card className="card-hover">
      <CardContent className="p-4">
        <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground mb-1">{label}</p>
        <p className="text-2xl font-bold font-heading tabular-nums">
          {typeof value === "number" ? animated : value}
        </p>
        {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  )
}

function FunnelBar({ steps }: { steps: { stage: string; count: number }[] }) {
  if (!steps.length) return null
  const max = steps[0]?.count || 1

  return (
    <Card>
      <CardContent className="p-5">
        <SectionLabel>Funil de Atendimento</SectionLabel>
        <div className="space-y-2">
          {steps.map((s, i) => {
            const pct = max > 0 ? (s.count / max) * 100 : 0
            const convPrev = i > 0 && steps[i - 1].count > 0
              ? ((s.count / steps[i - 1].count) * 100).toFixed(1)
              : null
            return (
              <div key={s.stage}>
                {convPrev && (
                  <div className="text-center py-0.5">
                    <span className="text-[10px] text-muted-foreground">{convPrev}% ↓</span>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <span className="w-28 text-[12px] text-muted-foreground font-medium truncate">{s.stage}</span>
                  <div className="flex-1 bg-secondary rounded h-7 overflow-hidden">
                    <div className="h-full bg-muted-foreground/30 rounded flex items-center px-3 transition-all duration-700"
                      style={{ width: `${Math.max(pct, 5)}%` }}>
                      <span className="text-[11px] font-semibold tabular-nums whitespace-nowrap">{s.count}</span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

export function ViewAtendimento({ year, month }: { year: number; month: number }) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const [umblerData, setUmblerData] = useState<any>(null)
  const [umblerLoading, setUmblerLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    fetch(`/api/atendimento_data?year=${year}&month=${month}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))

    // Buscar Umbler realtime em paralelo
    setUmblerLoading(true)
    fetch(`/api/umbler_realtime?year=${year}&month=${month}&limit=50`)
      .then(r => {
        if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error("not json")
        return r.json()
      })
      .then(d => { setUmblerData(d); setUmblerLoading(false) })
      .catch(() => { setUmblerData(null); setUmblerLoading(false) })
  }, [year, month])

  if (loading) return (
    <div className="space-y-4 view-enter">
      <div className="skeleton h-16 rounded-lg" />
      <div className="grid md:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map(i => <div key={i} className="skeleton h-24 rounded-lg" />)}
      </div>
      <div className="skeleton h-60 rounded-lg" />
    </div>
  )

  if (!data?.available) return (
    <div className="p-6 bg-secondary rounded-lg text-muted-foreground text-sm">
      Sem dados de atendimento Umbler disponiveis.
    </div>
  )

  const isCurrentMonth = data.mode === "current_month"
  const descartados = data.descartados || { total: 0, motivos: [] }

  // Dados variam conforme modo
  const totalLeads = data.total_leads || 0
  const agendaram = data.agendaram || 0
  const venderam = data.venderam || 0
  const semAgend = data.sem_agend_nem_venda || 0
  const semSdr = data.sem_sdr || 0
  const semNegocio = data.sem_negocio || 0
  const mqlCount = data.mql || 0

  return (
    <div className="space-y-5 view-enter">

      {/* CONTROLE DIARIO EM TEMPO REAL */}
      <DailyControlPanel />

      {/* Badge de modo */}
      <div className="flex items-center gap-2 text-[10px] text-muted-foreground uppercase tracking-[0.15em]">
        <div className={`w-1.5 h-1.5 rounded-full ${isCurrentMonth ? "bg-signal-success" : "bg-signal-warning"}`} />
        {isCurrentMonth ? `Dados ao vivo — ${data.period}` : "Historico Umbler (Fev-Mar)"}
      </div>

      {/* KPIs — modo atual */}
      {isCurrentMonth ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard label="Leads Captados" value={totalLeads} />
          <StatCard label="MQL" value={mqlCount}
            sub={`${totalLeads > 0 ? (mqlCount / totalLeads * 100).toFixed(0) : 0}% dos leads`} />
          <StatCard label="Com SDR" value={data.com_sdr || 0}
            sub={`${semSdr} sem SDR · ${semNegocio} Sem Negocio`} />
          <StatCard label="Agendaram" value={agendaram}
            sub={`${totalLeads > 0 ? (agendaram / totalLeads * 100).toFixed(1) : 0}% conversao`} />
          <StatCard label="Venderam" value={venderam} />
          <StatCard label="Sem Agend. nem Venda" value={semAgend}
            sub="Leads parados no funil" />
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard label="Leads Total" value={totalLeads} />
          <StatCard label="Abordados" value={data.abordados || 0}
            sub={`${totalLeads > 0 ? ((data.abordados || 0) / totalLeads * 100).toFixed(0) : 0}% receberam script`} />
          <StatCard label="Nao Abordados" value={data.nao_abordados || 0} />
          <StatCard label="Lead Respondeu" value={data.funnel?.find((f: any) => f.stage === "Lead Respondeu")?.count || 0} />
          <StatCard label="Sem Retorno SDR" value={data.sem_retorno_sdr || 0} />
          <StatCard label="Perdidos s/ Atend." value={data.perdidos_nao_atendidos?.total || 0} />
        </div>
      )}

      {/* Tempos */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-5">
            <SectionLabel>Tempo de Resposta</SectionLabel>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center p-4 bg-secondary rounded-lg">
                <p className="text-2xl font-bold font-heading tabular-nums">{data.tempos.criacao_1msg_mediana_h}h</p>
                <p className="text-[10px] text-muted-foreground uppercase mt-1">Mediana Criacao → 1ª Msg</p>
              </div>
              <div className="text-center p-4 bg-secondary rounded-lg">
                <p className="text-2xl font-bold font-heading tabular-nums">{data.tempos.sdr_resposta_mediana_h}h</p>
                <p className="text-[10px] text-muted-foreground uppercase mt-1">Mediana SDR → Resposta Lead</p>
              </div>
              <div className="text-center p-4 bg-secondary rounded-lg">
                <p className="text-2xl font-bold font-heading tabular-nums">{data.tempos.criacao_1msg_media_h}h</p>
                <p className="text-[10px] text-muted-foreground uppercase mt-1">Media Criacao → 1ª Msg</p>
              </div>
              <div className="text-center p-4 bg-secondary rounded-lg">
                <p className="text-2xl font-bold font-heading tabular-nums">{data.tempos.sdr_resposta_media_h}h</p>
                <p className="text-[10px] text-muted-foreground uppercase mt-1">Media SDR → Resposta Lead</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <FunnelBar steps={data.funnel} />
      </div>

      {/* Por SDR */}
      <Card>
        <CardContent className="p-5">
          <SectionLabel>Performance de Atendimento por SDR</SectionLabel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SDR</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">Chat</TableHead>
                <TableHead className="text-right">SDR Msg</TableHead>
                <TableHead className="text-right">Respondeu</TableHead>
                <TableHead className="text-right">Taxa</TableHead>
                <TableHead className="text-right">Tempo 1ª Msg</TableHead>
                <TableHead className="text-right">Tempo Resp.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.by_sdr.map((s: any) => (
                <TableRow key={s.name}>
                  <TableCell className="font-semibold">{s.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.leads}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.chat_criado}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.sdr_manual}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.lead_respondeu}</TableCell>
                  <TableCell className="text-right">
                    <ProgressRing pct={s.taxa_resposta} size={30} strokeWidth={2.5} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {s.tempo_medio_criacao_h > 0 ? `${s.tempo_medio_criacao_h}h` : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {s.tempo_medio_resposta_h > 0 ? `${s.tempo_medio_resposta_h}h` : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Perdidos nao atendidos — ALERTA */}
      {(data as any).perdidos_nao_atendidos?.leads?.length > 0 && (
        <Card className="border-signal-danger/20">
          <CardContent className="p-5">
            <SectionLabel>{`Leads Perdidos sem Atendimento · ${(data as any).perdidos_nao_atendidos.total} leads`}</SectionLabel>
            <p className="text-[12px] text-signal-danger mb-3">
              Estes leads foram perdidos sem receber a 1a mensagem do script. Oportunidades desperdicadas.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lead</TableHead>
                  <TableHead>SDR</TableHead>
                  <TableHead>Estagio</TableHead>
                  <TableHead>Chat</TableHead>
                  <TableHead>Criado em</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data as any).perdidos_nao_atendidos.leads.map((l: any, i: number) => (
                  <TableRow key={i}>
                    <TableCell className="font-semibold">{l.lead}</TableCell>
                    <TableCell>{l.sdr}</TableCell>
                    <TableCell className="text-signal-danger">{l.estagio}</TableCell>
                    <TableCell className="text-muted-foreground">{l.chat}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{l.criado}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Estagio (com breakdown atendido/nao) + Descartados */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-5">
            <SectionLabel>Distribuicao por Estagio</SectionLabel>
            <div className="space-y-2">
              {data.by_estagio.slice(0, 10).map((e: any) => {
                const maxCount = data.by_estagio[0]?.count || 1
                const pctNaoAtend = e.count > 0 ? (e.nao_atendidos / e.count * 100).toFixed(0) : "0"
                return (
                  <div key={e.estagio}>
                    <div className="flex justify-between mb-1">
                      <span className="text-[12px]">{e.estagio}</span>
                      <span className="text-[12px] tabular-nums text-muted-foreground">
                        {e.count} <span className={Number(pctNaoAtend) > 30 ? "text-signal-danger" : ""}>({pctNaoAtend}% s/ atend.)</span>
                      </span>
                    </div>
                    <div className="h-2 bg-secondary rounded-full overflow-hidden flex">
                      <div className="h-full bg-muted-foreground/40 transition-all duration-500"
                        style={{ width: `${(e.atendidos / maxCount) * 100}%` }} />
                      <div className="h-full bg-signal-danger/30 transition-all duration-500"
                        style={{ width: `${(e.nao_atendidos / maxCount) * 100}%` }} />
                    </div>
                  </div>
                )
              })}
              <div className="flex gap-4 mt-2 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-muted-foreground/40" /> Atendidos</span>
                <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-signal-danger/30" /> Nao atendidos</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <SectionLabel>{`Descartados / Desqualificados · ${descartados.total} leads`}</SectionLabel>
            {descartados.motivos.length > 0 ? (
              <div className="space-y-2">
                {descartados.motivos.map((m: any) => {
                  const maxCount = descartados.motivos[0]?.count || 1
                  return (
                    <div key={m.motivo}>
                      <div className="flex justify-between mb-1">
                        <span className="text-[12px] truncate max-w-[250px]">{m.motivo}</span>
                        <span className="text-[12px] tabular-nums text-muted-foreground ml-2">
                          {m.count} ({m.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
                        <div className="h-full rounded-full bg-signal-danger/30 transition-all duration-500"
                          style={{ width: `${(m.count / maxCount) * 100}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-[12px] text-muted-foreground">Sem dados de descarte</p>
            )}
          </CardContent>
        </Card>
      </div>
      {/* MONITORAMENTO UMBLER REAL-TIME */}
      {umblerLoading && (
        <Card>
          <CardContent className="p-5">
            <SectionLabel>Monitoramento Umbler — Carregando...</SectionLabel>
            <div className="skeleton h-40 rounded-lg" />
          </CardContent>
        </Card>
      )}

      {umblerData?.available && (
        <>
          <Card className="border-[#3b82f6]/20">
            <CardContent className="p-5">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-2 h-2 rounded-full bg-[#3b82f6] animate-pulse" />
                <SectionLabel>{`Monitoramento Umbler Real-Time · ${umblerData.analyzed} leads analisados`}</SectionLabel>
              </div>

              {/* Funil Umbler */}
              <div className="space-y-1 mb-4">
                {umblerData.funnel.map((f: any, i: number) => {
                  const max = umblerData.funnel[0]?.count || 1
                  const width = Math.max((f.count / max) * 100, 5)
                  const prev = i > 0 ? umblerData.funnel[i-1].count : 0
                  const conv = prev > 0 ? Math.round((f.count / prev) * 100) : 0
                  return (
                    <div key={f.stage}>
                      {i > 0 && (
                        <p className="text-center text-[10px] py-0.5 text-muted-foreground">{conv}% ↓</p>
                      )}
                      <div className="flex items-center gap-2">
                        <span className="w-28 text-[11px] text-muted-foreground">{f.stage}</span>
                        <div className="flex-1 h-5 bg-secondary rounded overflow-hidden">
                          <div className="h-full bg-[#3b82f6]/30 rounded flex items-center px-2 transition-all duration-500"
                            style={{ width: `${width}%` }}>
                            <span className="text-[10px] font-semibold tabular-nums">{f.count}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Por SDR */}
              {umblerData.by_sdr?.length > 0 && (
                <div>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground font-semibold mb-2">Por SDR</p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>SDR</TableHead>
                        <TableHead className="text-right">Leads</TableHead>
                        <TableHead className="text-right">Chat</TableHead>
                        <TableHead className="text-right">Bot</TableHead>
                        <TableHead className="text-right">SDR Msg</TableHead>
                        <TableHead className="text-right">Respondeu</TableHead>
                        <TableHead className="text-right">S/ Contato</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {umblerData.by_sdr.map((s: any) => (
                        <TableRow key={s.name}>
                          <TableCell className="font-semibold">{s.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.leads}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.chat}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.bot}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.sdr_msg}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.reply}</TableCell>
                          <TableCell className="text-right tabular-nums text-signal-danger">{s.no_contact}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Leads sem contato */}
          {umblerData.no_contact > 0 && (
            <Card className="border-signal-danger/20">
              <CardContent className="p-4">
                <SectionLabel>{`${umblerData.no_contact} leads sem contato no Umbler`}</SectionLabel>
                <div className="space-y-1">
                  {umblerData.no_contact_leads?.slice(0, 10).map((l: any, i: number) => (
                    <p key={i} className="text-[11px] flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-signal-danger flex-shrink-0" />
                      <span className="font-medium">{l.name}</span>
                      <span className="text-muted-foreground">· SDR: {l.sdr || "—"}</span>
                    </p>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {umblerData && !umblerData.available && umblerData.reason === "umbler_token_missing" && (
        <Card>
          <CardContent className="p-4">
            <SectionLabel>Monitoramento Umbler</SectionLabel>
            <p className="text-[11px] text-signal-warning">Token Umbler nao configurado. Adicione UMBLER_API_TOKEN nas env vars.</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
