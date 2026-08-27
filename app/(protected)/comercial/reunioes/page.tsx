import Link from "next/link"
import {
  listarReunioes,
  listarClosersSdrs,
  fmtDuracao,
  fmtData,
  type ReuniaoFiltros,
  type SinalAI,
} from "@/lib/reunioes"

const SINAL_CONFIG: Record<SinalAI, { label: string; color: string; bg: string }> = {
  "Fechou":   { label: "Fechou",   color: "#4ade80", bg: "rgba(74,222,128,0.12)" },
  "Quente":   { label: "Quente",   color: "#fb923c", bg: "rgba(251,146,60,0.12)" },
  "Morno":    { label: "Morno",    color: "#facc15", bg: "rgba(250,204,21,0.10)" },
  "Frio":     { label: "Frio",     color: "#94a3b8", bg: "rgba(148,163,184,0.10)" },
  "No-show":  { label: "No-show",  color: "#f87171", bg: "rgba(248,113,113,0.10)" },
  "Pendente": { label: "Pendente", color: "#a78bfa", bg: "rgba(167,139,250,0.10)" },
}

export const dynamic = "force-dynamic"

export default async function ReunioesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>
}) {
  const params = await searchParams
  const filtros: ReuniaoFiltros = {
    closerSdr: params.closer || undefined,
    cliente: params.q || undefined,
    desde: params.desde || undefined,
    ate: params.ate || undefined,
  }

  let reunioes: Awaited<ReturnType<typeof listarReunioes>> = []
  let closers: string[] = []
  let erro: string | null = null

  try {
    ;[reunioes, closers] = await Promise.all([
      listarReunioes(filtros, 200),
      listarClosersSdrs(),
    ])
  } catch (e) {
    erro = (e as Error).message
  }

  return (
    <div className="mx-auto max-w-7xl px-6 py-10">
      <header className="mb-8 flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white font-heading">
            Reuniões
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Histórico de calls do time gravadas via TL;DV — insights e transcripts.
          </p>
        </div>
        <span className="text-xs text-zinc-500 tabular-nums">
          {reunioes.length} resultado{reunioes.length === 1 ? "" : "s"}
        </span>
      </header>

      <form
        className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 md:grid-cols-4"
        method="get"
      >
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          <span className="font-semibold uppercase tracking-wider">Closer / SDR</span>
          <select
            name="closer"
            defaultValue={filtros.closerSdr || ""}
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
          >
            <option value="">Todos</option>
            {closers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          <span className="font-semibold uppercase tracking-wider">Cliente</span>
          <input
            name="q"
            defaultValue={filtros.cliente || ""}
            placeholder="busca por nome…"
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          <span className="font-semibold uppercase tracking-wider">Desde</span>
          <input
            type="date"
            name="desde"
            defaultValue={filtros.desde || ""}
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          <span className="font-semibold uppercase tracking-wider">Até</span>
          <input
            type="date"
            name="ate"
            defaultValue={filtros.ate || ""}
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
          />
        </label>

        <div className="md:col-span-4 flex justify-end gap-2">
          <Link
            href="/comercial/reunioes"
            className="rounded-md border border-white/10 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/[0.05]"
          >
            Limpar
          </Link>
          <button
            type="submit"
            className="rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
          >
            Filtrar
          </button>
        </div>
      </form>

      {erro && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          Falha ao carregar reuniões: {erro}
        </div>
      )}

      {!erro && reunioes.length === 0 && (
        <div className="rounded-md border border-white/[0.08] bg-white/[0.02] p-10 text-center text-sm text-zinc-500">
          Nenhuma reunião encontrada com esses filtros.
        </div>
      )}

      {!erro && reunioes.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]">
          <table className="w-full text-sm">
            <thead className="border-b border-white/8 bg-white/2 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Data</th>
                <th className="px-4 py-3 text-left font-semibold">Sinal</th>
                <th className="px-4 py-3 text-left font-semibold">Closer / SDR</th>
                <th className="px-4 py-3 text-left font-semibold">Cliente</th>
                <th className="px-4 py-3 text-left font-semibold hidden md:table-cell">Insight</th>
                <th className="px-4 py-3 text-right font-semibold">Duração</th>
                <th className="px-4 py-3 text-right font-semibold">Pontos</th>
              </tr>
            </thead>
            <tbody>
              {reunioes.map((r) => {
                const sinalCfg = r.sinal ? SINAL_CONFIG[r.sinal] : null
                return (
                  <tr
                    key={r.id}
                    className="border-b border-white/4 last:border-0 hover:bg-white/3"
                  >
                    <td className="px-4 py-3 text-zinc-300 tabular-nums whitespace-nowrap">
                      <Link href={`/comercial/reunioes/${r.id}`} className="hover:underline">
                        {fmtData(r.data_reuniao)}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      {sinalCfg ? (
                        <span
                          className="inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                          style={{ color: sinalCfg.color, background: sinalCfg.bg }}
                        >
                          {sinalCfg.label}
                        </span>
                      ) : (
                        <span className="text-zinc-600 text-[10px]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-zinc-200">
                      {r.closer_sdr || <span className="text-zinc-600">—</span>}
                    </td>
                    <td className="px-4 py-3 text-zinc-200">
                      {r.cliente_nome || <span className="text-zinc-600">—</span>}
                    </td>
                    <td className="px-4 py-3 text-zinc-500 text-xs max-w-sm truncate hidden md:table-cell"
                        title={r.insight ?? undefined}>
                      {r.insight || <span className="text-zinc-700">sem resumo</span>}
                    </td>
                    <td className="px-4 py-3 text-right text-zinc-300 tabular-nums whitespace-nowrap">
                      {fmtDuracao(r.duracao_seg)}
                    </td>
                    <td className="px-4 py-3 text-right text-zinc-300 tabular-nums">
                      {r.total_pontos}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
