"use client"

import { useState } from "react"
import { Send, Sparkles, AlertCircle, X } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

const DEFAULT_SUGGESTIONS = [
  "Quanto vendemos esse mês?",
  "Top closer da semana?",
  "Como está o ritmo da meta?",
  "Onde estamos perdendo no funil?",
]

function renderText(text: string) {
  if (!text) return null
  const blocks = text.split(/\n\n+/)
  return blocks.map((block, i) => {
    const lines = block.split("\n")
    const isList = lines.every((l) => /^\s*[-•]\s+/.test(l))
    if (isList) {
      return (
        <ul key={i} className="my-1.5 space-y-1">
          {lines.map((l, j) => (
            <li key={j} className="flex gap-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
              <span>{renderInline(l.replace(/^\s*[-•]\s+/, ""))}</span>
            </li>
          ))}
        </ul>
      )
    }
    return (
      <p key={i} className="my-1.5 first:mt-0 last:mb-0 leading-relaxed">
        {lines.map((l, j) => (
          <span key={j}>
            {renderInline(l)}
            {j < lines.length - 1 && <br />}
          </span>
        ))}
      </p>
    )
  })
}

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((p, i) =>
    /^\*\*[^*]+\*\*$/.test(p) ? (
      <strong key={i} className="font-semibold text-foreground">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <span key={i}>{p}</span>
    )
  )
}

interface QuickAskProps {
  suggestions?: string[]
  placeholder?: string
}

export function QuickAsk({ suggestions, placeholder }: QuickAskProps = {}) {
  const [input, setInput] = useState("")
  const [lastQ, setLastQ] = useState<string | null>(null)
  const [answer, setAnswer] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const SUGGESTIONS = suggestions ?? DEFAULT_SUGGESTIONS

  async function ask(text: string) {
    const trimmed = text.trim()
    if (!trimmed || loading) return
    setInput("")
    setLastQ(trimmed)
    setAnswer(null)
    setError(null)
    setLoading(true)
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ role: "user", content: trimmed }] }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error ?? `HTTP ${res.status}`)
        return
      }
      setAnswer(json.reply ?? "")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro inesperado")
    } finally {
      setLoading(false)
    }
  }

  function reset() {
    setLastQ(null)
    setAnswer(null)
    setError(null)
    setInput("")
  }

  const showAnswer = loading || lastQ || answer || error

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <Card size="sm" className="rounded-3xl transition-colors focus-within:ring-primary/30">
        <CardContent>
          <div className="flex items-center gap-2.5">
            <Sparkles className="size-4 shrink-0 text-primary" />
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  ask(input)
                }
              }}
              disabled={loading}
              placeholder={placeholder ?? "Pergunte aos seus dados…"}
              className="h-9 flex-1 border-0 bg-transparent px-0 text-[14px] shadow-none focus-visible:ring-0"
            />
            <Button
              size="icon-sm"
              onClick={() => ask(input)}
              disabled={!input.trim() || loading}
              aria-label="Enviar"
              className="rounded-full"
            >
              <Send className="size-3.5" />
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((s) => (
              <Badge
                key={s}
                variant="outline"
                onClick={() => ask(s)}
                className={cn(
                  "cursor-pointer rounded-full border-border/60 bg-foreground/[0.02] px-3 py-1 text-[11.5px] font-normal text-muted-foreground transition-colors",
                  "hover:border-foreground/15 hover:bg-foreground/[0.05] hover:text-foreground",
                  loading && "pointer-events-none opacity-50"
                )}
              >
                {s}
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>

      {showAnswer && (
        <Card size="sm" className="relative">
          <CardContent>
            {lastQ && (
              <p className="mb-3 text-[12px] text-muted-foreground">
                <span className="text-muted-foreground/70">Você perguntou:</span> {lastQ}
              </p>
            )}
            <div className="flex items-start gap-3">
              <Avatar size="sm" className="mt-0.5 ring-2 ring-cyan-500/20 dark:ring-cyan-400/30">
                <AvatarFallback className="neon-avatar">
                  <Sparkles className="size-3.5 drop-shadow-[0_0_3px_rgba(255,255,255,0.7)]" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 text-[13.5px] leading-relaxed text-foreground/90">
                {loading && (
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <span className="flex gap-1">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground" />
                      <span
                        className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground"
                        style={{ animationDelay: "0.2s" }}
                      />
                      <span
                        className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground"
                        style={{ animationDelay: "0.4s" }}
                      />
                    </span>
                    Buscando dados…
                  </span>
                )}
                {error && (
                  <span className="flex items-center gap-1.5 text-[13px] text-destructive">
                    <AlertCircle className="size-3.5" />
                    {error}
                  </span>
                )}
                {answer && <div>{renderText(answer)}</div>}
              </div>
              {(answer || error) && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  onClick={reset}
                  aria-label="Fechar"
                >
                  <X className="size-3" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
