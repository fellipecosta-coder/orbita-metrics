"use client"

import { useEffect, useState } from "react"
import { Plus, Trash2, Save, X, Pencil } from "lucide-react"

interface Meta {
  id: number
  metric: string
  periodo: "mensal" | "trimestral" | "anual"
  ano: number
  mes: number | null
  trimestre: number | null
  valor: number
  observacao: string | null
  criado_em: string
  atualizado_em: string
}

// Default computado lazy (não em module-scope) pra evitar timestamp diff
// entre server e client em casos extremos (renderização noturna na virada do dia).
function makeEmpty(): Partial<Meta> {
  const now = new Date()
  return {
    metric: "",
    periodo: "trimestral",
    ano: now.getFullYear(),
    trimestre: Math.ceil((now.getMonth() + 1) / 3),
    mes: null,
    valor: 0,
    observacao: "",
  }
}
// Stable reference pra usar como prop até o usuário interagir.
const EMPTY: Partial<Meta> = {
  metric: "",
  periodo: "trimestral",
  mes: null,
  valor: 0,
  observacao: "",
}

export default function MetasAdminPage() {
  const [metas, setMetas] = useState<Meta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Meta | null>(null)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<Partial<Meta>>(EMPTY)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/metas")
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || "erro")
      setMetas(j.metas)
    } catch (e) {
      setError(e instanceof Error ? e.message : "erro")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function save() {
    try {
      const isEdit = !!editing
      const url = isEdit ? `/api/admin/metas?id=${editing!.id}` : "/api/admin/metas"
      const method = isEdit ? "PATCH" : "POST"
      const body = {
        metric: draft.metric,
        periodo: draft.periodo,
        ano: Number(draft.ano),
        mes: draft.periodo === "mensal" ? Number(draft.mes) : null,
        trimestre: draft.periodo === "trimestral" ? Number(draft.trimestre) : null,
        valor: Number(draft.valor),
        observacao: draft.observacao ?? null,
      }
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || "erro ao salvar")
      setEditing(null)
      setCreating(false)
      setDraft(EMPTY)
      await load()
    } catch (e) {
      alert(e instanceof Error ? e.message : "erro")
    }
  }

  async function remove(id: number) {
    if (!confirm("Remover esta meta?")) return
    try {
      const res = await fetch(`/api/admin/metas?id=${id}`, { method: "DELETE" })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || "erro")
      await load()
    } catch (e) {
      alert(e instanceof Error ? e.message : "erro")
    }
  }

  if (loading) return <p className="text-[12px] text-zinc-500">Carregando metas…</p>
  if (error) return <p className="text-[12px] text-rose-400">Erro: {error}</p>

  const showForm = creating || editing

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-[11px] text-zinc-500">{metas.length} meta(s) cadastradas — usadas pelo metrics engine pra calcular vs_goal_pct.</p>
        {!showForm && (
          <button
            onClick={() => { setDraft(makeEmpty()); setCreating(true) }}
            className="flex items-center gap-1.5 rounded-md bg-white/[0.06] px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-white/[0.1]"
          >
            <Plus className="h-3 w-3" /> Nova meta
          </button>
        )}
      </div>

      {showForm && (
        <div className="mb-6 rounded-lg border border-white/[0.08] bg-black/40 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[12px] font-semibold text-zinc-200">
              {editing ? `Editando meta #${editing.id}` : "Nova meta"}
            </h3>
            <button
              onClick={() => { setEditing(null); setCreating(false); setDraft(EMPTY) }}
              className="text-zinc-500 hover:text-zinc-200"
              aria-label="Fechar formulário"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label="Métrica (técnica)">
              <input
                value={draft.metric ?? ""}
                onChange={(e) => setDraft({ ...draft, metric: e.target.value })}
                placeholder="ex: receita_total"
                className={inputCls}
              />
            </Field>
            <Field label="Período">
              <select
                value={draft.periodo ?? "trimestral"}
                onChange={(e) => setDraft({ ...draft, periodo: e.target.value as Meta["periodo"] })}
                className={inputCls}
              >
                <option value="mensal">mensal</option>
                <option value="trimestral">trimestral</option>
                <option value="anual">anual</option>
              </select>
            </Field>
            <Field label="Ano">
              <input
                type="number"
                value={draft.ano ?? new Date().getFullYear()}
                onChange={(e) => setDraft({ ...draft, ano: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            {draft.periodo === "mensal" && (
              <Field label="Mês (1-12)">
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={draft.mes ?? ""}
                  onChange={(e) => setDraft({ ...draft, mes: Number(e.target.value) })}
                  className={inputCls}
                />
              </Field>
            )}
            {draft.periodo === "trimestral" && (
              <Field label="Trimestre (1-4)">
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={draft.trimestre ?? ""}
                  onChange={(e) => setDraft({ ...draft, trimestre: Number(e.target.value) })}
                  className={inputCls}
                />
              </Field>
            )}
            <Field label="Valor-alvo">
              <input
                type="number"
                value={draft.valor ?? 0}
                onChange={(e) => setDraft({ ...draft, valor: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            <Field label="Observação" full>
              <textarea
                value={draft.observacao ?? ""}
                onChange={(e) => setDraft({ ...draft, observacao: e.target.value })}
                rows={2}
                placeholder="Contexto, racional, fonte…"
                className={inputCls + " resize-none"}
              />
            </Field>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              onClick={() => { setEditing(null); setCreating(false); setDraft(EMPTY) }}
              className="rounded-md px-3 py-1.5 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              Cancelar
            </button>
            <button
              onClick={save}
              className="flex items-center gap-1.5 rounded-md bg-zinc-100 px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-white"
            >
              <Save className="h-3 w-3" /> Salvar
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
        <table className="w-full text-left text-[11.5px]">
          <thead className="border-b border-white/[0.06] bg-white/[0.02] text-[10px] uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-3 py-2">Métrica</th>
              <th className="px-3 py-2">Período</th>
              <th className="px-3 py-2 text-right">Valor</th>
              <th className="px-3 py-2">Observação</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {metas.map((m) => (
              <tr key={m.id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-zinc-300">{m.metric}</td>
                <td className="whitespace-nowrap px-3 py-2 text-zinc-400">
                  {m.periodo} {m.ano}
                  {m.trimestre && ` · Q${m.trimestre}`}
                  {m.mes && ` · ${String(m.mes).padStart(2, "0")}`}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-zinc-200">
                  {Number(m.valor).toLocaleString("pt-BR")}
                </td>
                <td className="px-3 py-2 text-zinc-500">
                  <span className="line-clamp-1">{m.observacao ?? "—"}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <button
                    onClick={() => { setEditing(m); setDraft(m); setCreating(false) }}
                    className="mr-2 text-zinc-500 hover:text-zinc-200"
                    title="Editar"
                    aria-label="Editar meta"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => remove(m.id)}
                    className="text-zinc-500 hover:text-rose-400"
                    title="Remover"
                    aria-label="Remover meta"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {metas.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-zinc-500">
                  Nenhuma meta cadastrada.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const inputCls =
  "w-full rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-[12px] text-zinc-100 outline-none focus:border-white/[0.18]"

function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={full ? "md:col-span-2" : ""}>
      <label className="mb-1 block text-[10px] uppercase tracking-wide text-zinc-500">{label}</label>
      {children}
    </div>
  )
}
