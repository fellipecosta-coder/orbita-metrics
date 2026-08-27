"use client"

import { useState, useRef, useEffect, useCallback } from "react"
import dynamic from "next/dynamic"
import { ChatMessage, type ChatMessageData } from "./chat-message"
import { ChatInput } from "./chat-input"
import { ConversationsSidebar } from "./conversations-sidebar"
import { ChatHelpSheet } from "./chat-help-sheet"
import { Target, Trophy, Zap, TrendingUp, ChevronRight, ArrowRight, Square, Send } from "lucide-react"
import { OrbitaIcon } from "./orbita-icon"
import { ThinkingIndicator } from "./thinking-indicator"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// Lazy-load — não bloqueia first paint do chat
const OperationSnapshot = dynamic(
  () => import("./operation-snapshot").then((m) => ({ default: m.OperationSnapshot })),
  { ssr: false }
)

interface ApiChatResponse {
  reply?: string
  conversation_id?: string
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
  error?: string
}

interface MeResponse {
  authenticated: boolean
  user?: { id: string; email: string; nome: string; apelido: string; role: string }
}

interface SuggestionsResponse {
  suggestions: string[]
  user_email?: string
}

function genId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

export function ChatConversation() {
  const [messages, setMessages] = useState<ChatMessageData[]>([])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [loadingPhrase, setLoadingPhrase] = useState<string>("Pensando…")
  const [activeTools, setActiveTools] = useState<string[]>([])
  const [thinkingText, setThinkingText] = useState<string>("")

  // User + conversation state
  const [user, setUser] = useState<MeResponse["user"] | null>(null)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [convRefresh, setConvRefresh] = useState(0)

  // Suggestions personalizadas (histórico do user)
  const [personalSuggestions, setPersonalSuggestions] = useState<string[]>([])

  const bottomRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  // ─── Fetch user + suggestions on mount ───
  useEffect(() => {
    void fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: MeResponse | null) => {
        if (data?.authenticated) setUser(data.user)
      })
      .catch(() => {})
    void fetch("/api/suggestions")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SuggestionsResponse | null) => {
        if (data?.suggestions) setPersonalSuggestions(data.suggestions)
      })
      .catch(() => {})

    // Deep-link via ?c=<conversation_id> — carrega conversa direto
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search)
      const cid = sp.get("c")
      if (cid) {
        void handleSelectConversation(cid)
      }
    }
  }, [])

  // ─── Auto-scroll ───
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [messages, loading])

  // ─── Loading phrase carousel ───
  // Quando ha tools ativos, prioriza nome real ("Consultando get_metric…").
  // Caso contrario, roda carousel generico de frases consultivas.
  useEffect(() => {
    if (!loading) return
    if (activeTools.length > 0) {
      // Tool em execucao — mostra nome amigavel, sem rotacionar
      const friendly = activeTools[0]
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
      setLoadingPhrase(`Consultando ${friendly}…`)
      return
    }
    const phrases = [
      "Analisando o cenário…",
      "Cruzando dados da operação…",
      "Compondo perspectiva CEO + CFO…",
      "Refinando recomendação…",
    ]
    let i = 0
    setLoadingPhrase(phrases[0])
    const t = setInterval(() => {
      i = (i + 1) % phrases.length
      setLoadingPhrase(phrases[i])
    }, 2200)
    return () => clearInterval(t)
  }, [loading, activeTools])

  // ─── Send message ───
  // - Se `regenerateFromUserText` for passado, NÃO adiciona userMsg — apenas
  //   reenvia o histórico já truncado (usado por handleRegenerate).
  const send = useCallback(
    async (text: string, opts: { regenerate?: boolean } = {}) => {
      // Aborta qualquer request em andamento — segurança extra
      abortRef.current?.abort()

      let history: ChatMessageData[]
      if (opts.regenerate) {
        // Histórico já está truncado pelo regenerate; texto é a última msg user
        history = messages
      } else {
        const userMsg: ChatMessageData = {
          id: genId(),
          role: "user",
          content: text,
          timestamp: Date.now(),
        }
        history = [...messages, userMsg]
        setMessages(history)
        setInput("")
      }
      setLoading(true)
      setLoadingPhrase("Analisando o cenário…")
      setActiveTools([])
      setThinkingText("")

      // Placeholder do assistant — vai ser preenchido pelo stream de tokens
      const assistantId = genId()
      setMessages((cur) => [
        ...cur,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          timestamp: Date.now(),
        },
      ])

      const ac = new AbortController()
      abortRef.current = ac

      try {
        const resp = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: history.map((m) => ({
              role: m.role === "error" ? "assistant" : m.role,
              content: m.content,
            })),
            conversation_id: conversationId,
          }),
          signal: ac.signal,
        })
        if (!resp.ok || !resp.body) {
          throw new Error(`HTTP ${resp.status}`)
        }

        const reader = resp.body.getReader()
        const decoder = new TextDecoder()
        let buf = ""
        let acc = "" // texto acumulado do assistant
        let thinkingAcc = ""
        let toolCalls: ApiChatResponse["tool_calls"] = []
        let usage: ApiChatResponse["usage"] | undefined
        let errored = false

        const update = (patch: Partial<ChatMessageData>) =>
          setMessages((cur) =>
            cur.map((m) => (m.id === assistantId ? { ...m, ...patch } : m))
          )

        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          // SSE delimita eventos por blank line "\n\n"
          let idx: number
          while ((idx = buf.indexOf("\n\n")) !== -1) {
            const raw = buf.slice(0, idx)
            buf = buf.slice(idx + 2)
            if (!raw.startsWith("data: ")) continue
            const payload = raw.slice(6).trim()
            if (!payload) continue
            try {
              const evt = JSON.parse(payload) as {
                type: string
                delta?: string
                names?: string[]
                conversation_id?: string
                tool_calls?: ApiChatResponse["tool_calls"]
                usage?: ApiChatResponse["usage"]
                message?: string
                results?: ApiChatResponse["tool_calls"]
              }
              if (evt.type === "conversation") {
                if (evt.conversation_id && !conversationId) {
                  setConversationId(evt.conversation_id)
                  setConvRefresh((n) => n + 1)
                }
              } else if (evt.type === "text" && evt.delta) {
                acc += evt.delta
                update({ content: acc })
                // Limpa tools ativas + thinking quando começa a streamar texto
                if (activeTools.length > 0) setActiveTools([])
                if (thinkingAcc) {
                  thinkingAcc = ""
                  setThinkingText("")
                }
              } else if (evt.type === "thinking" && evt.delta) {
                // Acumulamos pra telemetria/futuro, mas não renderizamos no chat
                // — diretoria não-técnica. A frase de loading não muda.
                thinkingAcc += evt.delta
              } else if (evt.type === "tools_start" && evt.names) {
                setLoadingPhrase("Investigando…")
                setActiveTools(evt.names)
              } else if (evt.type === "tools_done") {
                setLoadingPhrase("Compondo análise…")
                setActiveTools([])
                // Acumula resultados parciais já no card pra citações aparecerem ao vivo
                if (Array.isArray(evt.results) && evt.results.length > 0) {
                  setMessages((cur) =>
                    cur.map((m) =>
                      m.id === assistantId
                        ? {
                            ...m,
                            tool_calls: [...(m.tool_calls ?? []), ...evt.results!],
                          }
                        : m
                    )
                  )
                }
              } else if (evt.type === "done") {
                toolCalls = evt.tool_calls
                usage = evt.usage
                update({ tool_calls: toolCalls, usage })
              } else if (evt.type === "error") {
                errored = true
                setMessages((cur) =>
                  cur.map((m) =>
                    m.id === assistantId
                      ? { ...m, role: "error", content: evt.message ?? "Erro desconhecido" }
                      : m
                  )
                )
              }
            } catch {
              /* JSON parse fail: ignora chunk corrompido */
            }
          }
        }

        // Edge case: nada de texto chegou mas nenhum erro — fallback
        if (!errored && !acc) {
          update({ content: "(sem resposta)" })
        }
      } catch (err) {
        // AbortError = user clicou stop. Não vira erro, só fecha o turn.
        if (err instanceof Error && err.name === "AbortError") {
          setMessages((cur) =>
            cur.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: m.content || "_(geração interrompida)_",
                  }
                : m
            )
          )
        } else {
          const message = err instanceof Error ? err.message : "Erro de rede"
          setMessages((cur) =>
            cur.map((m) =>
              m.id === assistantId
                ? { ...m, role: "error", content: message }
                : m
            )
          )
        }
      } finally {
        setLoading(false)
        setThinkingText("")
        abortRef.current = null
      }
    },
    [messages, conversationId, activeTools.length]
  )

  function handleStop() {
    abortRef.current?.abort()
  }

  function handleRegenerate(assistantMessageId: string) {
    if (loading) return
    // Acha o último user msg ANTES desse assistant e dropa tudo dali pra frente
    const idx = messages.findIndex((m) => m.id === assistantMessageId)
    if (idx === -1) return
    // Vai pra trás até achar o user
    let userIdx = idx - 1
    while (userIdx >= 0 && messages[userIdx].role !== "user") userIdx--
    if (userIdx < 0) return
    const lastUser = messages[userIdx]
    const truncated = messages.slice(0, userIdx + 1)
    setMessages(truncated)
    // Pequeno timeout pra garantir que setState rolou antes do send
    setTimeout(() => {
      void send(lastUser.content, { regenerate: true })
    }, 0)
  }

  // ─── Selecionar conversa do histórico ───
  async function handleSelectConversation(id: string | null) {
    if (!id) {
      setMessages([])
      setConversationId(null)
      return
    }
    try {
      const r = await fetch(`/api/conversations/${id}`)
      if (!r.ok) return
      const data = await r.json()
      const loaded: ChatMessageData[] = (data.messages ?? []).map(
        (m: {
          id: number
          role: string
          content: string
          tool_calls: unknown
          usage: unknown
          model: string | null
        }) => ({
          id: String(m.id),
          role: m.role as ChatMessageData["role"],
          content: m.content,
          tool_calls: (m.tool_calls as ChatMessageData["tool_calls"]) ?? undefined,
          usage: (m.usage as ChatMessageData["usage"]) ?? undefined,
        })
      )
      setMessages(loaded)
      setConversationId(id)
    } catch {
      /* silent */
    }
  }

  function handleSubmit() {
    const t = input.trim()
    if (!t || loading) return
    void send(t)
  }

  function handleShare() {
    if (!conversationId) return
    const url = `${window.location.origin}/chat?c=${conversationId}`
    navigator.clipboard.writeText(url).catch(() => {})
  }

  function handleFeedback(messageId: string, thumb: "up" | "down") {
    const msg = messages.find((m) => m.id === messageId)
    if (!msg) return
    void fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: messageId, thumb, content: msg.content }),
    }).catch(() => {})
  }

  function handleNew() {
    setMessages([])
    setConversationId(null)
    setInput("")
  }

  const isEmpty = messages.length === 0
  const userInitial = (user?.apelido?.[0] ?? user?.nome?.[0] ?? "?").toUpperCase()
  const displayName = user?.apelido || user?.nome || user?.email?.split("@")[0] || "Diretor"

  // Quick actions — ícones stroke conforme o protótipo
  const QUICK_ACTIONS = [
    {
      id: "meta",
      title: "Como está a meta?",
      sub: "Pace + projeção do mês",
      Icon: Target,
      prompt: "Como está a meta do mês? Quanto falta e qual o pace?",
    },
    {
      id: "time",
      title: "Top do time",
      sub: "Quem lidera, quem está abaixo",
      Icon: Trophy,
      prompt: "Quem é o top closer da semana e quem está com conversão baixa?",
    },
    {
      id: "diag",
      title: "Diagnóstico",
      sub: "O que mudou desde ontem",
      Icon: Zap,
      prompt: "O que mudou nas métricas desde ontem? Tem alguma anomalia?",
    },
    {
      id: "forecast",
      title: "Projeção 30d",
      sub: "Pipeline + forecast",
      Icon: TrendingUp,
      prompt: "Forecast 30 dias — pipeline + agendamentos sustentam a meta?",
    },
  ] as const

  const SUGG_GROUPS = [
    {
      title: "Receita & Meta",
      qs: [
        "Cash collected vs faturamento — temos gap?",
        "Vamos bater o Q2? Forecast 90d",
      ],
    },
    {
      title: "Time & Performance",
      qs: [
        "Algum SDR puxando a conversão para baixo?",
        "Concentração de receita no top 2 preocupa?",
      ],
    },
    {
      title: "Projeção & Pipeline",
      qs: [
        "Pipeline dos próximos 15d sustenta a meta?",
        "Renovações paradas que podem virar churn?",
      ],
    },
    {
      title: "Diagnóstico & Risco",
      qs: [
        "Por que a taxa de no-show subiu esta semana?",
        "Onde os leads qualificados estão travados?",
      ],
    },
  ] as const

  return (
    <div className="page-lit flex h-dvh">
      <div aria-hidden className="page-glow" />
      <div aria-hidden className="page-grid" />
      <div className="relative z-10 flex flex-1 overflow-hidden">
      {/* Sidebar esquerda — histórico de conversas (sub-sidebar do chat) */}
      <ConversationsSidebar
        activeId={conversationId}
        onSelect={handleSelectConversation}
        onNew={handleNew}
        refreshTrigger={convRefresh}
      />

      {/* Conteúdo principal */}
      <div className="flex flex-1 flex-col min-h-0 min-w-0">
        {/* Top bar — OrbitaIcon + "Órbita Intelligence" + badge de modelo */}
        <header
          className="flex h-[52px] shrink-0 items-center justify-between border-b border-white/[0.07] px-5"
          style={{ background: "rgba(8,8,10,.75)", backdropFilter: "blur(14px)" }}
        >
          <div className="flex items-center gap-2.5">
            <OrbitaIcon size={26} thinking={loading} />
            <span className="text-[13px] font-semibold text-zinc-200">Órbita Intelligence</span>
          </div>
          <div className="flex items-center gap-2">
            <ChatHelpSheet onSendExample={(q) => void send(q)} />
            {conversationId && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 rounded-full px-2.5 text-[11px] text-zinc-400"
                onClick={handleShare}
                aria-label="Copiar link"
              >
                Copiar link
              </Button>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.02] px-3 py-1 text-[11.5px] text-zinc-500">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ boxShadow: "0 0 6px #22c55e" }} />
              Claude Opus 4.7
            </span>
          </div>
        </header>

        {/* Mensagens */}
        <ScrollArea className="flex-1 min-h-0">
          <div className="mx-auto max-w-4xl px-8 py-10">
            {isEmpty ? (
              /* ── Empty state — espelha exatamente o protótipo ── */
              <div style={{ maxWidth: 700, margin: "0 auto", padding: "48px 0 64px" }}>

                {/* Hero: OrbitaIcon + label + h1 + sub + pill */}
                <div className="mb-8 flex flex-col items-center text-center">
                  <OrbitaIcon size={68} thinking={false} />
                  <div className="mt-4 text-[10px] font-bold uppercase tracking-[0.24em] text-zinc-500">
                    Órbita Intelligence
                  </div>
                  <h1 className="mt-2.5 text-[26px] font-bold tracking-tight text-zinc-50">
                    Pergunte sobre a operação
                  </h1>
                  <p className="mt-1.5 max-w-[400px] text-[14px] leading-relaxed text-zinc-400">
                    Métricas, anomalias, forecast e recomendações — em linguagem natural.
                  </p>
                  <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/[0.07] bg-white/[0.02] px-3.5 py-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ boxShadow: "0 0 7px #22c55e" }} />
                    <span className="text-[11.5px] text-zinc-400">online · responde em ~6s</span>
                  </div>
                </div>

                {/* Input */}
                <div
                  className="flex items-end gap-2.5 rounded-[14px] border border-white/[0.07] p-3 transition-all focus-within:border-zinc-400/35 focus-within:shadow-[0_0_0_3px_rgba(255,255,255,.05)]"
                  style={{ background: "rgba(255,255,255,.025)" }}
                >
                  <textarea
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault()
                        if (input.trim()) void send(input.trim())
                      }
                    }}
                    placeholder="Qual é o pace da meta? Como está o time?"
                    className="flex-1 resize-none border-none bg-transparent text-[14.5px] leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none"
                    style={{ paddingTop: 3 }}
                  />
                  <button
                    onClick={() => { if (input.trim()) void send(input.trim()) }}
                    className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors"
                    style={{ background: input.trim() ? "#fafafa" : "rgba(255,255,255,.07)" }}
                  >
                    <Send className="h-3.5 w-3.5" style={{ color: input.trim() ? "#0a0a0a" : "#71717a" }} />
                  </button>
                </div>
                <div className="mt-1.5 ml-0.5 text-[10.5px] text-zinc-700">
                  Enter envia · Shift+Enter nova linha
                </div>

                {/* Quick actions — 4 cards com ícone stroke */}
                <div className="mt-5 grid grid-cols-4 gap-2.5">
                  {QUICK_ACTIONS.map((q) => (
                    <button
                      key={q.id}
                      onClick={() => void send(q.prompt)}
                      className="group rounded-xl border border-white/[0.07] p-3.5 text-left transition-all hover:border-white/[0.18] hover:bg-white/[0.04]"
                      style={{ background: "rgba(255,255,255,.018)" }}
                    >
                      <div className="mb-2.5">
                        <q.Icon className="h-[18px] w-[18px] text-zinc-400" />
                      </div>
                      <div className="text-[13px] font-semibold leading-snug text-zinc-100">{q.title}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">{q.sub}</div>
                    </button>
                  ))}
                </div>

                {/* Snapshot da operação */}
                <div className="mt-7">
                  <div className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                    Snapshot da operação
                  </div>
                  <OperationSnapshot />
                </div>

                {/* Sugestões 2-col */}
                <div className="mt-7">
                  <div className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                    O que você quer entender hoje?
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {SUGG_GROUPS.map((g) => (
                      <div
                        key={g.title}
                        className="rounded-2xl border border-white/[0.07] p-4"
                        style={{ background: "rgba(255,255,255,.022)" }}
                      >
                        <div className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-500">
                          {g.title}
                        </div>
                        {g.qs.map((q) => (
                          <button
                            key={q}
                            onClick={() => void send(q)}
                            className="flex w-full gap-2 rounded-lg border-none bg-transparent py-1.5 text-left text-[13px] leading-snug text-zinc-400 transition-colors hover:text-zinc-100"
                          >
                            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-600" />
                            {q}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {messages.map((m, i) => {
                  // ultima mensagem do assistant é a que pode estar streamando
                  const lastAssistantIdx = (() => {
                    for (let j = messages.length - 1; j >= 0; j--) {
                      if (messages[j].role === "assistant") return j
                    }
                    return -1
                  })()
                  const isLastAssistant = i === lastAssistantIdx
                  return (
                    <ChatMessage
                      key={m.id}
                      message={m}
                      onFeedback={handleFeedback}
                      onRegenerate={m.role === "assistant" ? handleRegenerate : undefined}
                      onFollowUp={(q) => void send(q)}
                      userInitial={userInitial}
                      isStreaming={loading && isLastAssistant}
                    />
                  )
                })}
                {loading && <ThinkingIndicator phrase={loadingPhrase} />}
                <div ref={bottomRef} />
              </div>
            )}
          </div>
        </ScrollArea>

        {/* Input fixo no rodapé — só na conversa ativa.
            No empty state, o input vive no hero (topo). */}
        {!isEmpty && (
          <div className="shrink-0 border-t border-border/40 bg-background/60 px-6 py-4 backdrop-blur-md">
            <div className="mx-auto max-w-3xl space-y-2">
              {loading && (
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleStop}
                    className="h-7 rounded-full border-rose-500/30 bg-rose-500/[0.06] px-3 text-[11.5px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                    aria-label="Parar geração"
                  >
                    <Square className="size-3 fill-current" />
                    Parar
                  </Button>
                </div>
              )}
              <ChatInput
                value={input}
                onChange={setInput}
                onSubmit={handleSubmit}
                disabled={loading}
                loading={loading}
              />
            </div>
          </div>
        )}
      </div>
      </div>

    </div>
  )
}
