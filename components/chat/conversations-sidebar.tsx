"use client"

import { useEffect, useState } from "react"
import {
  Plus,
  MessageSquare,
  Trash2,
  Pencil,
  Check,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const COLLAPSED_KEY = "chat:sidebar-collapsed"

export interface ConversationItem {
  id: string
  title: string
  message_count: number
  atualizada_em: string
  total_tokens_in?: number
  total_tokens_out?: number
}

interface Props {
  activeId: string | null
  onSelect: (id: string | null) => void
  onNew: () => void
  refreshTrigger?: number
}

function _formatRelative(iso: string): string {
  const d = new Date(iso)
  const diffMs = Date.now() - d.getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return "agora"
  if (mins < 60) return `${mins}min`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d`
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
}

export function ConversationsSidebar({
  activeId,
  onSelect,
  onNew,
  refreshTrigger = 0,
}: Props) {
  const [list, setList] = useState<ConversationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState("")
  const [query, setQuery] = useState("")
  // Default colapsado — historico abre como icone do lado esquerdo,
  // user expande quando quiser (preferencia persiste em localStorage).
  const [collapsed, setCollapsed] = useState(false)

  // Hidrata preferência do user (localStorage); evita flash visual
  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      const stored = window.localStorage.getItem(COLLAPSED_KEY)
      if (stored === "0") setCollapsed(false)
    } catch {
      /* localStorage indisponível em algum modo */
    }
  }, [])

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v
      try {
        window.localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0")
      } catch {
        /* idem */
      }
      return next
    })
  }

  async function refresh() {
    setLoading(true)
    try {
      const r = await fetch("/api/conversations")
      if (!r.ok) {
        setList([])
        return
      }
      const data = await r.json()
      setList(data.conversations ?? [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [refreshTrigger])

  async function handleDelete(id: string, e: React.MouseEvent) {
    e.stopPropagation()
    if (!confirm("Arquivar conversa?")) return
    await fetch(`/api/conversations/${id}`, { method: "DELETE" })
    if (activeId === id) onSelect(null)
    refresh()
  }

  async function handleRenameSave(id: string) {
    const title = editValue.trim()
    if (!title) {
      setEditingId(null)
      return
    }
    await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    })
    setEditingId(null)
    refresh()
  }

  function handleRenameStart(id: string, current: string, e: React.MouseEvent) {
    e.stopPropagation()
    setEditingId(id)
    setEditValue(current)
  }

  if (collapsed) {
    return (
      <aside className="flex h-full w-12 shrink-0 flex-col items-center border-r border-border/40 bg-background/40 py-3 backdrop-blur">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={toggleCollapsed}
              aria-label="Mostrar histórico"
              className="mb-1"
            >
              <PanelLeftOpen className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Mostrar histórico</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onNew}
              aria-label="Nova conversa"
            >
              <Plus className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Nova conversa</TooltipContent>
        </Tooltip>
      </aside>
    )
  }

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-border/40 bg-background/40 backdrop-blur">
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border/40 px-4">
        <div className="flex items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={toggleCollapsed}
                aria-label="Recolher histórico"
              >
                <PanelLeftClose className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Recolher</TooltipContent>
          </Tooltip>
          <span className="text-[10.5px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Histórico
          </span>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="xs" variant="outline" onClick={onNew} className="rounded-full">
              <Plus className="size-3" />
              Nova
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Iniciar nova conversa</TooltipContent>
        </Tooltip>
      </div>

      {/* Busca */}
      {list.length > 4 && (
        <div className="border-b border-border/40 px-3 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground/50" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar conversa…"
              className="h-7 pl-7 pr-7 text-[11.5px]"
              aria-label="Buscar conversa no histórico"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground/50 transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Limpar busca"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Lista */}
      <ScrollArea className="flex-1 min-h-0">
        <div className="px-2 py-2">
          {loading ? (
            <div className="px-2 py-6 text-center text-[11.5px] text-muted-foreground">
              Carregando…
            </div>
          ) : list.length === 0 ? (
            <div className="px-2 py-8 text-center text-[12px] text-muted-foreground/70">
              Nenhuma conversa ainda.
              <br />
              Comece fazendo uma pergunta.
            </div>
          ) : (() => {
            const q = query.trim().toLowerCase()
            const filtered = q
              ? list.filter((c) => (c.title || "").toLowerCase().includes(q))
              : list
            if (filtered.length === 0) {
              return (
                <div className="px-2 py-6 text-center text-[11.5px] text-muted-foreground/70">
                  Nenhuma conversa bate com “{query}”.
                </div>
              )
            }
            return (
            <ul className="space-y-0.5">
              {filtered.map((c) => (
                <li
                  key={c.id}
                  onClick={() => onSelect(c.id)}
                  className={cn(
                    "group relative flex cursor-pointer items-start gap-2.5 rounded-2xl px-2.5 py-2 transition-colors",
                    activeId === c.id
                      ? "bg-muted text-foreground before:absolute before:left-0 before:top-1/2 before:h-5 before:w-0.5 before:-translate-y-1/2 before:rounded-r-full before:bg-primary"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                  )}
                >
                  <MessageSquare
                    className={cn(
                      "mt-0.5 size-3.5 shrink-0",
                      activeId === c.id ? "text-primary" : "text-muted-foreground/60"
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    {editingId === c.id ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameSave(c.id)
                            if (e.key === "Escape") setEditingId(null)
                          }}
                          onClick={(e) => e.stopPropagation()}
                          autoFocus
                          className="h-7 px-2 text-[12px]"
                        />
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRenameSave(c.id)
                          }}
                          className="text-emerald-400 hover:text-emerald-300"
                        >
                          <Check className="size-3" />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation()
                            setEditingId(null)
                          }}
                        >
                          <X className="size-3" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div
                          className={cn(
                            "truncate text-[12.5px]",
                            activeId === c.id ? "font-medium" : "",
                            !c.title && "italic text-muted-foreground/70",
                          )}
                        >
                          {c.title || `Conversa de ${new Date(c.atualizada_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1.5 text-[10.5px] text-muted-foreground/60">
                          <span>{_formatRelative(c.atualizada_em)}</span>
                          <span className="font-mono tabular-nums">{c.message_count} msgs</span>
                        </div>
                      </>
                    )}
                  </div>
                  {editingId !== c.id && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={(e) => handleRenameStart(c.id, c.title, e)}
                            aria-label="Renomear"
                          >
                            <Pencil className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">Renomear</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={(e) => handleDelete(c.id, e)}
                            aria-label="Arquivar"
                            className="hover:text-rose-300"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">Arquivar</TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            )
          })()}
        </div>
      </ScrollArea>
    </aside>
  )
}
