import Link from "next/link"
import { notFound } from "next/navigation"
import {
  obterReuniao,
  fmtDuracao,
  fmtData,
  CATEGORIA_LABEL,
  CATEGORIA_ORDEM,
  type ReuniaoPonto,
} from "@/lib/reunioes"
import { AiInsightsPanel } from "@/components/comercial/ai-insights-panel"

export const dynamic = "force-dynamic"

const CAT_BADGE: Record<ReuniaoPonto["categoria"], string> = {
  perfil: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  dores: "bg-red-500/15 text-red-300 border-red-500/30",
  financeiro: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  resultado: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  action: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  outros: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
}

export default async function ReuniaoDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { reuniao, pontos } = await obterReuniao(id)

  if (!reuniao) notFound()

  const pontosPorCategoria = CATEGORIA_ORDEM.map((cat) => ({
    cat,
    pontos: pontos.filter((p) => p.categoria === cat),
  })).filter((g) => g.pontos.length > 0)

  const transcriptItems = reuniao.transcript?.data ?? []

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <div className="mb-6">
        <Link
          href="/comercial/reunioes"
          className="text-xs text-zinc-500 hover:text-zinc-300"
        >
          ← Voltar
        </Link>
      </div>

      <header className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight text-white font-heading">
          {reuniao.nome}
        </h1>
        <div className="mt-3 grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          <Info label="Data" value={fmtData(reuniao.data_reuniao)} />
          <Info label="Duração" value={fmtDuracao(reuniao.duracao_seg)} />
          <Info label="Closer / SDR" value={reuniao.closer_sdr || "—"} />
          <Info label="Cliente" value={reuniao.cliente_nome || "—"} />
        </div>
        {reuniao.cliente_email && (
          <p className="mt-3 text-xs text-zinc-500">
            {reuniao.cliente_email}
          </p>
        )}
        {reuniao.url_tldv && (
          <a
            href={reuniao.url_tldv}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
          >
            ▶ Assistir no TL;DV
          </a>
        )}
      </header>

      <div className="mb-6">
        <AiInsightsPanel
          reuniaoId={reuniao.id}
          initialSummary={reuniao.ai_summary ?? null}
        />
      </div>

      {pontosPorCategoria.length === 0 ? (
        <div className="rounded-md border border-white/[0.08] bg-white/[0.02] p-10 text-center text-sm text-zinc-500">
          Sem highlights registrados para essa reunião.
        </div>
      ) : (
        <section className="mb-10 space-y-6">
          {pontosPorCategoria.map(({ cat, pontos }) => (
            <div
              key={cat}
              className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5"
            >
              <div className="mb-3 flex items-center gap-2">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${CAT_BADGE[cat]}`}
                >
                  {CATEGORIA_LABEL[cat]}
                </span>
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {pontos.length} ponto{pontos.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="space-y-3">
                {pontos.map((p) => (
                  <li
                    key={p.id}
                    className="border-l-2 border-white/[0.08] pl-4 text-sm text-zinc-300"
                  >
                    {p.topico && (
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        {p.topico}
                      </p>
                    )}
                    <p>{p.texto}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {transcriptItems.length > 0 && (
        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5">
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-zinc-300">
              Transcript completo ({transcriptItems.length} falas)
            </summary>
            <div className="mt-4 max-h-[600px] space-y-3 overflow-y-auto pr-2">
              {transcriptItems.map((t, i) => (
                <div key={i} className="text-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {t.speaker || "—"}
                    {typeof t.startTime === "number" && (
                      <span className="ml-2 tabular-nums text-zinc-600">
                        {Math.floor(t.startTime / 60)}:
                        {String(Math.floor(t.startTime % 60)).padStart(2, "0")}
                      </span>
                    )}
                  </p>
                  <p className="text-zinc-300">{t.text}</p>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
        {label}
      </p>
      <p className="mt-1 text-sm text-white">{value}</p>
    </div>
  )
}
