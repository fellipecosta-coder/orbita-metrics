"use client"

import { useEffect, useState } from "react"
import { Plus, Trash2, Save, X, Pencil } from "lucide-react"

interface Pauta {
  id: number
  data: string
  autor: string | null
  canal: string | null
  texto_resumo: string | null
  texto_original: string | null
  tags: string[] | null
  metricas_mencionadas: string[] | null
  pessoas_mencionadas: string[] | null
  importancia: number | null
  link_slack: string | null
  criado_em: string
}

// Default computado lazy (não em module-scope) — evita timestamp diff server/client.
function makeEmpty(): Partial<Pauta> {
  return {
    data: new Date().toISOString().slice(0, 10),
    autor: "",
    texto_resumo: "",
    texto_original: "",
    tags: [],
    metricas_mencionadas: [],
    importancia: 3,
  }
}
const EMPTY: Partial<Pauta> = {
  autor: "",
  texto_resumo: "",
  texto_original: "",
  tags: [],
  metricas_mencionadas: [],
  importancia: 3,
}

export default function PautasAdminPage() {
  const [pautas, setPautas] = useState<Pauta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Pauta | null>(null)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<Partial<Pauta>>(EMPTY)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/pautas")
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || "erro")
      setPautas(j.pautas)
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
      const url = isEdit ? `/api/admin/pautas?id=${editing!.id}` : "/api/admin/pautas"
      const method = isEdit ? "PATCH" : "POST"
      const body = {
        ...draft,
        tags: parseList(draft.tags),
        metricas_mencionadas: parseList(draft.metricas_mencionadas),
        pessoas_mencionadas: parseList(draft.pessoas_mencionadas),
        importancia: Number(draft.importancia ?? 3),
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
    if (!confirm("Remover esta pauta?")) return
    try {
      const res = await fetch(`/api/admin/pautas?id=${id}`, { method: "DELETE" })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || "erro")
      await load()
    } catch (e) {
      alert(e instanceof Error ? e.message : "erro")
    }
  }

  if (loading) return <p className="text-[12px] text-zinc-500">Carregando pautas…</p>
  if (error) return <p className="text-[12px] text-rose-400">Erro: {error}</p>

  const showForm = creating || editing
  const lockBgColor = "bg-black/40"

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-[11px] text-zinc-500">{pautas.length} pauta(s) registradas — origem Slack #qg-vendas ou manual.</p>
        {!showForm && (
          <button
            onClick={() => { setDraft(makeEmpty()); setCreating(true) }}
            className="flex items-center gap-1.5 rounded-md bg-white/[0.06] px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-white/[0.1]"
          >
            <Plus className="h-3 w-3" /> Nova pauta
          </button>
        )}
      </div>

      {showForm && (
        <div className={`mb-6 rounded-lg border border-white/[0.08] ${lockBgColor} p-4`}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[12px] font-semibold text-zinc-200">
              {editing ? `Editando pauta #${editing.id}` : "Nova pauta"}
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
            <Field label="Data">
              <input
                type="date"
                value={draft.data ?? ""}
                onChange={(e) => setDraft({ ...draft, data: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Autor">
              <input
                value={draft.autor ?? ""}
                onChange={(e) => setDraft({ ...draft, autor: e.target.value })}
                placeholder="Ex: Vidigal"
                className={inputCls}
              />
            </Field>
            <Field label="Resumo" full>
              <textarea
                value={draft.texto_resumo ?? ""}
                onChange={(e) => setDraft({ ...draft, texto_resumo: e.target.value })}
                rows={2}
                placeholder="1-2 frases concisas"
                className={inputCls + " resize-none"}
              />
            </Field>
            <Field label="Texto original" full>
              <textarea
                value={draft.texto_original ?? ""}
                onChange={(e) => setDraft({ ...draft, texto_original: e.target.value })}
                rows={3}
                placeholder="Conteúdo completo da mensagem"
                className={inputCls + " resize-none"}
              />
            </Field>
            <Field label="Tags (vírgula)">
              <input
                value={asString(draft.tags)}
                onChange={(e) => setDraft({ ...draft, tags: e.target.value as unknown as string[] })}
                placeholder="ex: no-show, sprint, fechamento"
                className={inputCls}
              />
            </Field>
            <Field label="Métricas (vírgula)">
              <input
                value={asString(draft.metricas_mencionadas)}
                onChange={(e) => setDraft({ ...draft, metricas_mencionadas: e.target.value as unknown as string[] })}
                placeholder="ex: receita_total, taxa_no_show"
                className={inputCls}
              />
            </Field>
            <Field label="Pessoas (vírgula)">
              <input
                value={asString(draft.pessoas_mencionadas)}
                onChange={(e) => setDraft({ ...draft, pessoas_mencionadas: e.target.value as unknown as string[] })}
                placeholder="ex: Bruno, Otávio"
                className={inputCls}
              />
            </Field>
            <Field label="Importância (1-5)">
              <input
                type="number"
                min={1}
                max={5}
                value={draft.importancia ?? 3}
                onChange={(e) => setDraft({ ...draft, importancia: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            <Field label="Link Slack (opcional)" full>
              <input
                value={draft.link_slack ?? ""}
                onChange={(e) => setDraft({ ...draft, link_slack: e.target.value })}
                placeholder="https://orbita.slack.com/archives/..."
                className={inputCls}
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
              <th className="px-3 py-2">Data</th>
              <th className="px-3 py-2">Autor</th>
              <th className="px-3 py-2">Resumo</th>
              <th className="px-3 py-2">Tags</th>
              <th className="px-3 py-2 text-center">Imp.</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {pautas.map((p) => (
              <tr key={p.id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                <td className="whitespace-nowrap px-3 py-2 text-zinc-400">{p.data}</td>
                <td className="whitespace-nowrap px-3 py-2 text-zinc-300">{p.autor ?? "—"}</td>
                <td className="px-3 py-2 text-zinc-200">
                  <span className="line-clamp-2">{p.texto_resumo ?? "—"}</span>
                </td>
                <td className="px-3 py-2 text-zinc-500">
                  {(p.tags ?? []).slice(0, 3).map((t) => (
                    <span key={t} className="mr-1 rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px]">{t}</span>
                  ))}
                </td>
                <td className="px-3 py-2 text-center font-mono text-zinc-400">{p.importancia ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <button
                    onClick={() => { setEditing(p); setDraft(p); setCreating(false) }}
                    className="mr-2 text-zinc-500 hover:text-zinc-200"
                    title="Editar"
                    aria-label="Editar pauta"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => remove(p.id)}
                    className="text-zinc-500 hover:text-rose-400"
                    title="Remover"
                    aria-label="Remover pauta"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {pautas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-zinc-500">
                  Nenhuma pauta ainda. Aguardando sync do #qg-vendas ou criar manualmente.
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

function parseList(v: unknown): string[] | null {
  if (Array.isArray(v)) return v.length ? v : null
  if (typeof v !== "string") return null
  const arr = v.split(",").map((s) => s.trim()).filter(Boolean)
  return arr.length ? arr : null
}

function asString(v: unknown): string {
  if (Array.isArray(v)) return v.join(", ")
  if (typeof v === "string") return v
  return ""
}
