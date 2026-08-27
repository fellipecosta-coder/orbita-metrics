"use client"

import { Activity, Clock, CheckCircle, AlertTriangle } from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"

const CRON_JOBS = [
  { name: "Daily Report", path: "/api/alerts/notify", schedule: "21h BRT", weekdays: "Seg-Sex" },
  { name: "Afternoon Alert", path: "/api/alerts/alert", schedule: "17h BRT", weekdays: "Seg-Sex" },
  { name: "Morning Alert", path: "/api/alerts/morning-alert", schedule: "14h BRT", weekdays: "Seg-Sex" },
  { name: "Hourly Check", path: "/api/alerts/hourly-check", schedule: "18h BRT", weekdays: "Seg-Sex" },
  { name: "Cal.com Report", path: "/api/alerts/cal-daily-report", schedule: "23h BRT", weekdays: "Seg-Sex" },
  { name: "Sync Comparecimentos", path: "/api/alerts/sync-comparecimentos", schedule: "09h BRT", weekdays: "Seg-Sex" },
  { name: "Pipeline Report", path: "/api/alerts/pipeline-report", schedule: "23h BRT", weekdays: "Seg-Sex" },
  { name: "Stale Leads", path: "/api/alerts/stale-leads-report", schedule: "12h BRT", weekdays: "Seg-Sex" },
  { name: "Umbler Funnel", path: "/api/alerts/daily-umbler-report", schedule: "12h BRT", weekdays: "Ter-Sab" },
  { name: "Sheets Summary", path: "/api/alerts/daily-sheets-report", schedule: "22h BRT", weekdays: "Seg-Sex" },
  { name: "Abordagem", path: "/api/alerts/abordagem-report", schedule: "10:30h BRT", weekdays: "Seg-Sex" },
  { name: "Pipeline ETL", path: "/api/pipeline_run", schedule: "09h UTC", weekdays: "Seg-Sex" },
]

const WEBHOOKS = [
  { name: "TL;DV", path: "/api/webhooks/tldv", description: "Meeting transcripts + highlights" },
  { name: "Cal.com", path: "/api/webhooks/cal", description: "Booking events (show-up/no-show)" },
  { name: "Umbler", path: "/api/webhooks/umbler", description: "Chat message events" },
]

export default function MonitoramentoPage() {
  return (
    <>
      <PageHeader>
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-3 sm:px-8">
          <a href="/hub" className="text-[12px] text-zinc-500 transition-colors hover:text-zinc-200">
            Órbita
          </a>
          <span className="text-xs text-zinc-700">/</span>
          <span className="text-[12px] font-semibold tracking-tight text-zinc-200">Monitoramento</span>
        </div>
      </PageHeader>

      <div className="mx-auto max-w-5xl px-6 py-8 sm:px-8">
      <p className="mb-8 text-[12.5px] text-zinc-500">
        Status dos cron jobs, webhooks e integrações — execuções recentes e saúde dos pipelines.
      </p>

      {/* Cron Jobs */}
      <div className="mb-8">
        <h2 className="mb-4 flex items-center gap-2 text-[16px] font-semibold text-white">
          <Clock className="h-4 w-4 text-blue-400" />
          Cron Jobs ({CRON_JOBS.length})
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CRON_JOBS.map((job) => (
            <div
              key={job.path}
              className="card-refined flex items-start gap-3 p-4"
            >
              <Activity className="mt-0.5 h-4 w-4 flex-shrink-0 text-zinc-500" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-white">
                  {job.name}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {job.schedule} · {job.weekdays}
                </p>
                <p className="mt-1 truncate font-mono text-[10px] text-zinc-600">
                  {job.path}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Webhooks */}
      <div className="mb-8">
        <h2 className="mb-4 flex items-center gap-2 text-[16px] font-semibold text-white">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          Webhooks ({WEBHOOKS.length})
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {WEBHOOKS.map((wh) => (
            <div
              key={wh.path}
              className="card-refined flex items-start gap-3 p-4"
            >
              <CheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-white">
                  {wh.name}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {wh.description}
                </p>
                <p className="mt-1 truncate font-mono text-[10px] text-zinc-600">
                  {wh.path}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* API Integrations */}
      <div>
        <h2 className="mb-4 flex items-center gap-2 text-[16px] font-semibold text-white">
          <CheckCircle className="h-4 w-4 text-cyan-400" />
          Integracoes
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { name: "Zoho CRM", desc: "Pipeline, deals, leads" },
            { name: "Google Sheets", desc: "Planilha Unificada | Datalake" },
            { name: "Slack", desc: "Alerts, reports, webhooks" },
            { name: "Cal.com", desc: "Bookings, show-ups" },
            { name: "TL;DV", desc: "Meeting transcripts" },
            { name: "Umbler Talk", desc: "Chat monitoring" },
          ].map((int) => (
            <div key={int.name} className="card-refined p-4">
              <p className="text-[13px] font-medium text-white">{int.name}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">{int.desc}</p>
            </div>
          ))}
        </div>
      </div>
      </div>
    </>
  )
}
