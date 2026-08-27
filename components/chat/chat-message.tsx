"use client"

import { useState } from "react"
import {
  AlertCircle,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
  TrendingDown,
  Lightbulb,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  RotateCw,
} from "lucide-react"
import { ChatChart, type ChartSpec } from "./chat-chart"
import { ChatSparkline, type ChatSparklineSpec } from "./chat-sparkline"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { parseResponse } from "@/lib/chat/response-types"
import { OrbitaIcon } from "./orbita-icon"
import { ResponseHeader } from "./response-header"
import { FollowUpChips } from "./follow-up-chips"
// Nota: ToolCallDisplay + MessageSources existem mas NÃO são renderizados aqui —
// o chat é pra diretoria não-técnica. Telemetria de tools fica em /admin/chat-telemetria.

export interface ChatMessageData {
  id: string
  role: "user" | "assistant" | "error"
  content: string
  tool_calls?: Array<{
    name: string
    input: unknown
    output?: unknown
    error?: string
    duration_ms: number
  }>
  usage?: {
    input_tokens: number
    output_tokens: number
    cache_read_tokens?: number
    cache_creation_tokens?: number
    model?: string
  }
  timestamp: number
}

interface Props {
  message: ChatMessageData
  onFeedback?: (id: string, value: "up" | "down") => void
  onRegenerate?: (id: string) => void
  onFollowUp?: (q: string) => void
  userInitial?: string
  /** Indica se o assistant ainda esta streamando — desabilita chips/regenerate */
  isStreaming?: boolean
}

// =============================================================================
// Inline renderer — auto-formata R$/% como pills, **bold**, [link](url), `code`
// =============================================================================

function MoneyPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-baseline rounded-md bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[12.5px] font-semibold tabular-nums text-emerald-200 ring-1 ring-emerald-500/20">
      {children}
    </span>
  )
}

function PercentPill({ value, raw }: { value: number; raw: string }) {
  const sign = value > 0.5 ? "pos" : value < -0.5 ? "neg" : "neutral"
  const color =
    sign === "pos"
      ? "bg-emerald-500/10 text-emerald-200 ring-emerald-500/20"
      : sign === "neg"
        ? "bg-rose-500/10 text-rose-200 ring-rose-500/20"
        : "bg-foreground/[0.04] text-muted-foreground ring-foreground/[0.08]"
  const Icon = sign === "pos" ? TrendingUp : sign === "neg" ? TrendingDown : null
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[12.5px] font-semibold tabular-nums ring-1",
        color
      )}
    >
      {Icon && <Icon className="h-2.5 w-2.5" />}
      {raw}
    </span>
  )
}

const INLINE_RE = new RegExp(
  [
    "(\\[([^\\]]+)\\]\\(([^)]+)\\))",
    "(\\*\\*([^*]+)\\*\\*)",
    "(R\\$\\s?[\\d.,]+\\s?[kKmM]?)",
    "([+-]?\\d{1,4}(?:[.,]\\d{1,3})?\\s?%)",
    "(`([^`]+)`)",
    "([+\\-\\u2212]?\\d{1,3}(?:[.,]\\d{1,2})?\\s?p\\.p\\.)",
  ].join("|"),
  "g"
)

function renderInline(text: string, keyBase = ""): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let last = 0
  let k = 0
  const re = new RegExp(INLINE_RE.source, "g")
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const key = `${keyBase}-${k++}`
    if (m[1]) {
      out.push(
        <a
          key={key}
          href={m[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
        >
          {m[2]}
        </a>
      )
    } else if (m[4]) {
      out.push(
        <strong key={key} className="font-semibold text-foreground">
          {m[5]}
        </strong>
      )
    } else if (m[6]) {
      out.push(<MoneyPill key={key}>{m[6]}</MoneyPill>)
    } else if (m[7]) {
      const num = parseFloat(m[7].replace(",", ".").replace("%", "").trim())
      out.push(<PercentPill key={key} value={isFinite(num) ? num : 0} raw={m[7]} />)
    } else if (m[8]) {
      out.push(
        <code
          key={key}
          className="rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[12px] text-foreground/90"
        >
          {m[9]}
        </code>
      )
    } else if (m[10]) {
      // Pontos percentuais (p.p.) — mesmo tratamento de sinal/cor do PercentPill.
      const num = parseFloat(
        m[10].replace("−", "-").replace(",", ".").replace(/\s?p\.p\.$/, "").trim()
      )
      out.push(<PercentPill key={key} value={isFinite(num) ? num : 0} raw={m[10]} />)
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

// =============================================================================
// Callouts (insight / acao / atencao / ok) — refinados com Card-like styling
// =============================================================================

interface Callout {
  icon: React.ElementType
  label: string
  bgClass: string
  borderClass: string
  iconClass: string
  labelClass: string
  textClass: string
}

const CALLOUTS: Record<string, Callout> = {
  insight: {
    icon: Lightbulb,
    label: "Insight",
    bgClass: "bg-amber-500/[0.06]",
    borderClass: "border-l-amber-400/60",
    iconClass: "text-amber-300",
    labelClass: "text-amber-300/80",
    textClass: "text-amber-50/95",
  },
  acao: {
    icon: ArrowRight,
    label: "Ação",
    bgClass: "bg-sky-500/[0.06]",
    borderClass: "border-l-sky-400/60",
    iconClass: "text-sky-300",
    labelClass: "text-sky-300/80",
    textClass: "text-sky-50/95",
  },
  atencao: {
    icon: AlertTriangle,
    label: "Risco",
    bgClass: "bg-rose-500/[0.06]",
    borderClass: "border-l-rose-400/60",
    iconClass: "text-rose-300",
    labelClass: "text-rose-300/80",
    textClass: "text-rose-50/95",
  },
  ok: {
    icon: CheckCircle2,
    label: "Positivo",
    bgClass: "bg-emerald-500/[0.06]",
    borderClass: "border-l-emerald-400/60",
    iconClass: "text-emerald-300",
    labelClass: "text-emerald-300/80",
    textClass: "text-emerald-50/95",
  },
}

function detectCallout(line: string): { kind: keyof typeof CALLOUTS; body: string } | null {
  if (/^💡\s+/.test(line)) return { kind: "insight", body: line.replace(/^💡\s+/, "") }
  if (/^⚠️?\s+/.test(line)) return { kind: "atencao", body: line.replace(/^⚠️?\s+/, "") }
  if (/^✓\s+/.test(line)) return { kind: "ok", body: line.replace(/^✓\s+/, "") }
  if (/^→\s+/.test(line)) return { kind: "acao", body: line.replace(/^→\s+/, "") }
  return null
}

const KPI_LINE = /^\*\*([^*:]+):\*\*\s+(.+)$/

function CalloutBlock({
  kind,
  children,
}: {
  kind: keyof typeof CALLOUTS
  children: React.ReactNode
}) {
  const c = CALLOUTS[kind]
  const Icon = c.icon
  return (
    <div
      className={cn(
        "my-3 flex items-start gap-3 rounded-r-xl border-l-2 px-4 py-3",
        c.borderClass,
        c.bgClass
      )}
    >
      <Icon className={cn("mt-[3px] h-4 w-4 shrink-0", c.iconClass)} />
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "mb-0.5 text-[10px] font-semibold uppercase tracking-[0.2em]",
            c.labelClass
          )}
        >
          {c.label}
        </div>
        <div className={cn("text-[13.5px] leading-relaxed", c.textClass)}>
          {children}
        </div>
      </div>
    </div>
  )
}

type BlockPart =
  | { kind: "text"; value: string }
  | { kind: "chart"; spec: ChartSpec | null }
  | { kind: "sparkline"; spec: ChatSparklineSpec | null }
  | { kind: "code"; lang: string; value: string }

function splitChartBlocks(text: string): BlockPart[] {
  const out: BlockPart[] = []
  // Captura QUALQUER ```lang\n...```; tratamos chart/sparkline separadamente, demais viram code block.
  const re = /```([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)```/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ kind: "text", value: text.slice(last, m.index).trim() })
    const lang = (m[1] ?? "").toLowerCase()
    if (lang === "chart") {
      let spec: ChartSpec | null = null
      try {
        spec = JSON.parse(m[2].trim()) as ChartSpec
      } catch {
        spec = null
      }
      out.push({ kind: "chart", spec })
    } else if (lang === "sparkline") {
      let spec: ChatSparklineSpec | null = null
      try {
        spec = JSON.parse(m[2].trim()) as ChatSparklineSpec
      } catch {
        spec = null
      }
      out.push({ kind: "sparkline", spec })
    } else {
      out.push({ kind: "code", lang: lang || "text", value: m[2] })
    }
    last = m.index + m[0].length
  }
  if (last < text.length) {
    const rest = text.slice(last).trim()
    if (rest) out.push({ kind: "text", value: rest })
  }
  if (out.length === 0) out.push({ kind: "text", value: text })
  return out
}

function CodeBlock({ lang, value }: { lang: string; value: string }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }).catch(() => {})
  }
  return (
    <div className="my-3 overflow-hidden rounded-xl border border-border/60 bg-muted/40">
      <div className="flex items-center justify-between border-b border-border/40 px-3 py-1.5 text-[10.5px] uppercase tracking-wider text-muted-foreground">
        <span>{lang}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 normal-case tracking-normal text-[11px] hover:bg-foreground/[0.06] hover:text-foreground"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? "copiado" : "copiar"}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[12px] leading-relaxed text-foreground/90">
        <code>{value}</code>
      </pre>
    </div>
  )
}

// Detecta tabela markdown: linhas começando com | + separator de --- na 2ª linha.
function tryRenderTable(lines: string[], keyBase: string): React.ReactNode | null {
  if (lines.length < 2) return null
  const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l)
  if (!lines.every(isRow)) return null
  const sep = lines[1]
  if (!/^\s*\|[\s|:-]+\|\s*$/.test(sep) || !/-/.test(sep)) return null

  const parseRow = (l: string): string[] =>
    l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())

  const headers = parseRow(lines[0])
  const rows = lines.slice(2).map(parseRow)
  return (
    <div key={keyBase} className="relative my-3">
      <div className="overflow-x-auto rounded-xl border border-border/60 scrollbar-thin">
        <table className="w-full border-collapse text-[12.5px]">
        <thead className="bg-muted/40">
          <tr>
            {headers.map((h, i) => (
              <th
                key={i}
                className="border-b border-border/60 px-3 py-2 text-left font-semibold text-foreground/90"
              >
                {renderInline(h, `${keyBase}-h-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-border/30 last:border-0">
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-1.5 align-top text-foreground/85">
                  {renderInline(cell, `${keyBase}-r${i}-c${j}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground/60 sm:hidden" aria-hidden>
        → role lateralmente
      </p>
    </div>
  )
}

function renderMarkdown(text: string): React.ReactNode {
  if (!text) return null
  const parts = splitChartBlocks(text)
  return parts.map((part, idx) => {
    if (part.kind === "chart") {
      if (!part.spec) {
        return (
          <div
            key={`chart-${idx}`}
            className="my-3 rounded-xl border border-dashed border-rose-500/30 bg-rose-500/5 px-3 py-2 text-[11px] text-rose-300"
          >
            ⚠️ Spec do gráfico inválido (JSON mal-formado).
          </div>
        )
      }
      return <ChatChart key={`chart-${idx}`} spec={part.spec} />
    }
    if (part.kind === "sparkline") {
      if (!part.spec) {
        return (
          <div
            key={`sparkline-${idx}`}
            className="my-3 rounded-xl border border-dashed border-rose-500/30 bg-rose-500/5 px-3 py-2 text-[11px] text-rose-300"
          >
            ⚠️ Spec do sparkline inválido (JSON mal-formado).
          </div>
        )
      }
      return <ChatSparkline key={`sparkline-${idx}`} spec={part.spec} />
    }
    if (part.kind === "code") {
      return <CodeBlock key={`code-${idx}`} lang={part.lang} value={part.value} />
    }
    return <div key={`text-${idx}`}>{renderTextBlocks(part.value)}</div>
  })
}

function renderTextBlocks(text: string): React.ReactNode {
  if (!text) return null
  const blocks = text.split(/\n\n+/)
  return blocks.map((block, i) => {
    const lines = block.split("\n")
    const k = `b-${i}`

    if (/^###\s+/.test(lines[0])) {
      return (
        <h3
          key={k}
          className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground/80"
        >
          {renderInline(lines[0].replace(/^###\s+/, ""), k)}
        </h3>
      )
    }
    if (/^##\s+/.test(lines[0])) {
      return (
        <h2
          key={k}
          className="mb-2 mt-5 font-heading text-[16px] font-semibold tracking-tight text-foreground"
        >
          {renderInline(lines[0].replace(/^##\s+/, ""), k)}
        </h2>
      )
    }
    if (lines.every((l) => /^>\s+/.test(l))) {
      return (
        <blockquote
          key={k}
          className="my-3 border-l-2 border-border pl-3 text-[13px] italic text-muted-foreground"
        >
          {lines.map((l, j) => (
            <div key={j}>{renderInline(l.replace(/^>\s+/, ""), `${k}-${j}`)}</div>
          ))}
        </blockquote>
      )
    }
    if (lines.length === 1) {
      const co = detectCallout(lines[0])
      if (co) {
        return (
          <CalloutBlock key={k} kind={co.kind}>
            {renderInline(co.body, k)}
          </CalloutBlock>
        )
      }
    }
    const table = tryRenderTable(lines, k)
    if (table) return table
    const allKpi = lines.length >= 2 && lines.every((l) => KPI_LINE.test(l))
    if (allKpi) {
      return (
        <Card key={k} size="sm" className="my-3">
          <CardContent className="grid gap-1">
            {lines.map((l, j) => {
              const match = l.match(KPI_LINE)!
              return (
                <div
                  key={j}
                  className="flex items-baseline justify-between gap-3 border-b border-border/40 py-1.5 last:border-0"
                >
                  <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    {match[1]}
                  </span>
                  <span className="text-right text-[13.5px] font-medium text-foreground">
                    {renderInline(match[2], `${k}-${j}`)}
                  </span>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )
    }
    const isList = lines.every((l) => /^\s*[-•]\s+/.test(l) || /^\s*\d+\.\s+/.test(l))
    if (isList) {
      const ordered = /^\s*\d+\.\s+/.test(lines[0])
      const Tag = ordered ? "ol" : "ul"
      return (
        <Tag
          key={k}
          className={cn(
            "my-2 space-y-1.5",
            ordered && "list-inside list-decimal marker:text-muted-foreground"
          )}
        >
          {lines.map((l, j) => {
            const stripped = l.replace(/^\s*[-•]\s+/, "").replace(/^\s*\d+\.\s+/, "")
            const co = detectCallout(stripped)
            if (co) {
              return (
                <li key={j} className="list-none">
                  <CalloutBlock kind={co.kind}>
                    {renderInline(co.body, `${k}-${j}`)}
                  </CalloutBlock>
                </li>
              )
            }
            return (
              <li key={j} className={ordered ? "" : "flex gap-2"}>
                {!ordered && (
                  <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
                )}
                <span className="flex-1">{renderInline(stripped, `${k}-${j}`)}</span>
              </li>
            )
          })}
        </Tag>
      )
    }
    if (lines.some((l) => detectCallout(l))) {
      return (
        <div key={k} className="space-y-1">
          {lines.map((l, j) => {
            const co = detectCallout(l)
            if (co) {
              return (
                <CalloutBlock key={j} kind={co.kind}>
                  {renderInline(co.body, `${k}-${j}`)}
                </CalloutBlock>
              )
            }
            return (
              <p key={j} className="leading-relaxed">
                {renderInline(l, `${k}-${j}`)}
              </p>
            )
          })}
        </div>
      )
    }
    return (
      <p key={k} className="my-3 max-w-[68ch] leading-[1.7] tracking-[-0.003em] first:mt-0 last:mb-0">
        {renderInline(block, k)}
      </p>
    )
  })
}

// =============================================================================
// Component
// =============================================================================

export function ChatMessage({
  message,
  onFeedback,
  onRegenerate,
  onFollowUp,
  userInitial = "?",
  isStreaming = false,
}: Props) {
  const [thumb, setThumb] = useState<"up" | "down" | null>(null)
  const [copied, setCopied] = useState(false)

  function handleFeedback(value: "up" | "down") {
    setThumb(value)
    onFeedback?.(message.id, value)
  }

  function handleCopy() {
    navigator.clipboard
      .writeText(message.content)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }

  if (message.role === "user") {
    return (
      <div className="mb-5 flex justify-end gap-2.5">
        <div
          className="max-w-[74%] text-[14px] leading-[1.55] text-zinc-100"
          style={{
            padding: "11px 16px",
            borderRadius: "14px 14px 3px 14px",
            background: "rgba(255,255,255,.055)",
            border: "1px solid rgba(255,255,255,.1)",
          }}
        >
          {message.content}
        </div>
        {/* Avatar do usuário — círculo cinza com inicial */}
        <div
          className="mt-0.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-zinc-300"
          style={{ background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.1)" }}
        >
          {userInitial}
        </div>
      </div>
    )
  }

  if (message.role === "error") {
    return (
      <div className="flex animate-[fadeInUp_0.3s_ease-out] items-start gap-3">
        <Avatar size="sm" className="mt-1 ring-2 ring-rose-500/20">
          <AvatarFallback className="bg-gradient-to-br from-rose-500/20 to-rose-500/5 text-rose-300">
            <AlertCircle className="h-3.5 w-3.5" />
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] px-4 py-3 text-[14px] leading-relaxed text-rose-300">
          {message.content}
        </div>
      </div>
    )
  }

  // Resposta tipada — parser de [tipo:X] + **TL;DR** + [followups: A | B | C]
  const parsed = parseResponse(message.content)
  const hasHeader = parsed.kind !== "text" || !!parsed.tldr
  const showChips = parsed.followups.length > 0 && !!onFollowUp && !isStreaming

  return (
    <div className="group mb-7 flex items-start gap-3">
      {/* OrbitaIcon — logo cromado + anel prateado, igual ao protótipo */}
      <div className="mt-0.5 shrink-0">
        <OrbitaIcon size={30} thinking={isStreaming} />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {hasHeader && <ResponseHeader kind={parsed.kind} tldr={parsed.tldr} />}
        <div className="prose-chat text-[14.5px] leading-[1.7] tracking-[-0.003em] text-foreground/95 [&_strong]:font-semibold [&_strong]:text-foreground">
          {renderMarkdown(parsed.body)}
        </div>
        {showChips && <FollowUpChips suggestions={parsed.followups} onSelect={onFollowUp!} />}
        {/* Feedback row — só aparece quando há conteúdo e não está streamando */}
        {!isStreaming && message.content.length > 0 && (
        <div className="mt-3.5 flex items-center gap-0.5">
          {[
            { id: "up",   icon: <ThumbsUp className="h-3 w-3" />,   onClick: () => handleFeedback("up"),   activeClass: "bg-emerald-500/14 text-emerald-400" },
            { id: "down", icon: <ThumbsDown className="h-3 w-3" />, onClick: () => handleFeedback("down"), activeClass: "bg-rose-500/14 text-rose-400" },
            { id: "copy", icon: copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />, onClick: handleCopy, activeClass: "" },
            ...(onRegenerate ? [{ id: "regen", icon: <RotateCw className="h-3 w-3" />, onClick: () => onRegenerate(message.id), activeClass: "" }] : []),
          ].map((btn) => (
            <button
              key={btn.id}
              onClick={btn.onClick}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-[7px] border-none text-zinc-600 transition-colors hover:bg-white/[0.04] hover:text-zinc-300",
                (btn.id === "up" && thumb === "up") && btn.activeClass,
                (btn.id === "down" && thumb === "down") && btn.activeClass,
              )}
              style={{ background: "transparent" }}
            >
              {btn.icon}
            </button>
          ))}
        </div>
        )}
      </div>
    </div>
  )
}
