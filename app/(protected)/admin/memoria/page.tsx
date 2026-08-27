"use client"

// UI da memória do diretor — fatos persistidos que vão pro system prompt do chat.
// CRUD básico (criar, editar inline, pin/unpin, arquivar). v0 — sem embeddings.

import { useEffect, useState } from "react"
import { Pin, PinOff, Trash2, Plus, Edit2, Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

type Category = "preferencia" | "contexto_operacional" | "meta" | "pessoa" | "outro"

interface UserFact {
  id: number
  fact: string
  category: Category | null
  source: "manual" | "auto"
  pinned: boolean
  archived: boolean
  created_at: string
  updated_at: string
}

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "preferencia", label: "Preferência" },
  { value: "contexto_operacional", label: "Contexto operacional" },
  { value: "meta", label: "Meta" },
  { value: "pessoa", label: "Pessoa" },
  { value: "outro", label: "Outro" },
]

const CATEGORY_COLOR: Record<Category, string> = {
  preferencia: "bg-cyan-500/10 text-cyan-300 ring-cyan-500/20",
  contexto_operacional: "bg-violet-500/10 text-violet-300 ring-violet-500/20",
  meta: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20",
  pessoa: "bg-rose-500/10 text-rose-300 ring-rose-500/20",
  outro: "bg-zinc-500/10 text-zinc-300 ring-zinc-500/20",
}

export default function MemoriaPage() {
  const [facts, setFacts] = useState<UserFact[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [draftCategory, setDraftCategory] = useState<Category>("contexto_operacional")
  const [draftPinned, setDraftPinned] = useState(true)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editText, setEditText] = useState("")

  async function load() {
    setLoading(true)
    setErr(null)
    try {
      const r = await fetch("/api/memory/facts")
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      setFacts(j.facts ?? [])
    } catch (e) {
      setErr(e instanceof Error ? e.message : "erro")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  async function handleCreate() {
    const text = draft.trim()
    if (text.length < 3) return
    try {
      const r = await fetch("/api/memory/facts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fact: text, category: draftCategory, pinned: draftPinned }),
      })
      if (!r.ok) throw new Error("erro ao criar")
      setDraft("")
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "erro")
    }
  }

  async function handleToggle(id: number, patch: Partial<UserFact>) {
    try {
      const r = await fetch(`/api/memory/facts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      })
      if (!r.ok) throw new Error("erro ao atualizar")
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "erro")
    }
  }

  async function handleArchive(id: number) {
    if (!confirm("Arquivar este fato? Ele para de ir pro system prompt.")) return
    try {
      const r = await fetch(`/api/memory/facts/${id}`, { method: "DELETE" })
      if (!r.ok) throw new Error("erro ao arquivar")
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "erro")
    }
  }

  function startEdit(f: UserFact) {
    setEditingId(f.id)
    setEditText(f.fact)
  }

  async function commitEdit() {
    if (editingId == null) return
    const text = editText.trim()
    if (text.length < 3) {
      setEditingId(null)
      return
    }
    await handleToggle(editingId, { fact: text })
    setEditingId(null)
  }

  const pinned = facts.filter((f) => f.pinned)
  const others = facts.filter((f) => !f.pinned)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-foreground">
          Memória do diretor
        </h1>
        <p className="mt-1 max-w-prose text-[12.5px] text-muted-foreground">
          Fatos persistidos que o chat carrega em <strong className="font-semibold">toda</strong>{" "}
          conversa. <span className="text-amber-300">Pinned</span> = sempre vai pro system prompt.
          Os demais entram em <code>buildFactsBlock</code> por recência (top 20). Pode referenciar
          itens do <code>contexto/</code> (ex: &quot;considere meu OKR vendas_recorrentes&quot;,
          &quot;usa playbook X de <code>contexto/business/playbooks/</code>&quot;).
        </p>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12.5px] text-rose-300">
          {err}
        </div>
      )}

      {/* Form de novo fato */}
      <Card className="rounded-2xl border-border/60">
        <div className="space-y-3 px-5 py-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.15em] text-foreground/85">
              Adicionar fato
            </h2>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-muted-foreground hover:text-foreground">
              <input
                type="checkbox"
                checked={draftPinned}
                onChange={(e) => setDraftPinned(e.target.checked)}
                className="accent-amber-400"
              />
              Pin (sempre injetar)
            </label>
          </div>
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ex: minha meta de receita é R$1,2M/mês; ignore deals com ano=1899; o Closer X tá em férias até dia 15"
            rows={2}
            className="resize-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  onClick={() => setDraftCategory(c.value)}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[10.5px] uppercase tracking-wider ring-1",
                    draftCategory === c.value
                      ? CATEGORY_COLOR[c.value]
                      : "bg-transparent text-muted-foreground ring-border/60 hover:text-foreground"
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              onClick={handleCreate}
              disabled={draft.trim().length < 3}
              className="rounded-full"
            >
              <Plus className="size-3" />
              Salvar
            </Button>
          </div>
        </div>
      </Card>

      {loading && <p className="text-[12px] text-muted-foreground">Carregando…</p>}

      {!loading && (
        <>
          <FactsSection title="Pinned" facts={pinned} onToggle={handleToggle} onArchive={handleArchive} editingId={editingId} editText={editText} setEditText={setEditText} startEdit={startEdit} commitEdit={commitEdit} cancelEdit={() => setEditingId(null)} />
          <FactsSection title="Outros" facts={others} onToggle={handleToggle} onArchive={handleArchive} editingId={editingId} editText={editText} setEditText={setEditText} startEdit={startEdit} commitEdit={commitEdit} cancelEdit={() => setEditingId(null)} />
        </>
      )}
    </div>
  )
}

function FactsSection({
  title,
  facts,
  onToggle,
  onArchive,
  editingId,
  editText,
  setEditText,
  startEdit,
  commitEdit,
  cancelEdit,
}: {
  title: string
  facts: UserFact[]
  onToggle: (id: number, patch: Partial<UserFact>) => void
  onArchive: (id: number) => void
  editingId: number | null
  editText: string
  setEditText: (s: string) => void
  startEdit: (f: UserFact) => void
  commitEdit: () => void
  cancelEdit: () => void
}) {
  if (facts.length === 0) {
    return (
      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground/70">
          {title}
        </h2>
        <p className="text-[12px] text-muted-foreground">Nenhum fato.</p>
      </section>
    )
  }
  return (
    <section>
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground/70">
        {title} <span className="text-muted-foreground/60">({facts.length})</span>
      </h2>
      <ul className="space-y-2">
        {facts.map((f) => {
          const isEditing = editingId === f.id
          const catCls = f.category ? CATEGORY_COLOR[f.category] : CATEGORY_COLOR.outro
          return (
            <li
              key={f.id}
              className="group flex items-start gap-3 rounded-2xl border border-border/60 bg-card/40 px-4 py-3"
            >
              <button
                onClick={() => onToggle(f.id, { pinned: !f.pinned })}
                aria-label={f.pinned ? "Despinar" : "Pinar"}
                className={cn(
                  "mt-0.5 shrink-0 rounded-md p-1 transition-colors",
                  f.pinned
                    ? "text-amber-400 hover:bg-amber-500/10"
                    : "text-muted-foreground/40 hover:text-foreground"
                )}
              >
                {f.pinned ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                {isEditing ? (
                  <Textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={2}
                    className="resize-none text-[13px]"
                    autoFocus
                  />
                ) : (
                  <div className="text-[13px] leading-relaxed text-foreground/90">{f.fact}</div>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-muted-foreground">
                  {f.category && (
                    <span
                      className={cn(
                        "inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] uppercase tracking-wider ring-1",
                        catCls
                      )}
                    >
                      {f.category.replace(/_/g, " ")}
                    </span>
                  )}
                  <span className="font-mono">
                    atualizado em {f.updated_at.slice(0, 10)}
                  </span>
                  {f.source === "auto" && <span className="italic">auto</span>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                {isEditing ? (
                  <>
                    <Button size="icon-xs" variant="ghost" onClick={commitEdit} aria-label="Salvar">
                      <Check className="size-3" />
                    </Button>
                    <Button size="icon-xs" variant="ghost" onClick={cancelEdit} aria-label="Cancelar">
                      <X className="size-3" />
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => startEdit(f)}
                      aria-label="Editar"
                    >
                      <Edit2 className="size-3" />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => onArchive(f.id)}
                      aria-label="Arquivar"
                      className="hover:text-rose-400"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
