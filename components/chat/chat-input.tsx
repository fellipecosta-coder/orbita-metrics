"use client"

import { useRef, useEffect } from "react"
import { Send, Loader2 } from "lucide-react"
import { AudioInputButton } from "./audio-input-button"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface Props {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  disabled: boolean
  loading: boolean
  placeholder?: string
}

export function ChatInput({
  value,
  onChange,
  onSubmit,
  disabled,
  loading,
  placeholder = "Pergunte sobre vendas, agendamentos, leads…",
}: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null)

  // Auto-resize textarea conforme conteúdo
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = "auto"
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`
  }, [value])

  function handleKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envia. Shift+Enter = nova linha. Cmd/Ctrl+Enter também envia
    // (atalho redundante pra quem vem de Slack/Notion onde só esse vale).
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (!disabled && value.trim()) onSubmit()
      return
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      if (!disabled && value.trim()) onSubmit()
    }
  }

  const isSubmittable = !disabled && value.trim().length > 0
  const charCount = value.length
  // Heuristic: alerta a partir de ~3000 chars (≈ 750 tokens). Não bloqueia.
  const charWarning = charCount >= 3000

  return (
    <div
      className={cn(
        "group flex flex-col rounded-3xl border border-border bg-card/80 px-4 py-2 shadow-md backdrop-blur transition-all",
        "focus-within:border-primary/40 focus-within:shadow-lg focus-within:ring-2 focus-within:ring-primary/15"
      )}
    >
      <Textarea
        ref={taRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKey}
        placeholder={placeholder}
        rows={1}
        disabled={disabled}
        aria-label="Caixa de pergunta"
        aria-describedby="chat-input-hint"
        className="min-h-0 resize-none border-0 bg-transparent px-0 py-2 text-[14.5px] text-foreground placeholder:text-muted-foreground/60 shadow-none focus-visible:ring-0"
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1">
          <AudioInputButton
            disabled={disabled}
            onTranscript={(text) => {
              onChange(value ? `${value} ${text}` : text)
              taRef.current?.focus()
            }}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <span id="chat-input-hint" className="text-[10.5px] text-muted-foreground/60">
                <kbd className="rounded bg-muted px-1 py-0.5 font-mono text-[9.5px]">Enter</kbd> envia ·{" "}
                <kbd className="hidden rounded bg-muted px-1 py-0.5 font-mono text-[9.5px] sm:inline">⇧+Enter</kbd>
                <span className="hidden sm:inline"> nova linha</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">
              Shift+Enter = nova linha · Cmd/Ctrl+Enter = enviar · Áudio em PT-BR
            </TooltipContent>
          </Tooltip>
          {charCount > 200 && (
            <span
              className={cn(
                "ml-1 text-[10.5px] tabular-nums",
                charWarning ? "text-amber-400" : "text-muted-foreground/50",
              )}
              aria-live="polite"
            >
              {charCount.toLocaleString("pt-BR")} caracteres
            </span>
          )}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              onClick={onSubmit}
              disabled={!isSubmittable}
              aria-label="Enviar pergunta"
              className="rounded-full"
            >
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">Enviar (Enter)</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
