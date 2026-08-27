"use client"

import { useState, useEffect, useRef } from "react"
import { ExternalLink, RefreshCw, Maximize2 } from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"

const LOOKER_EMBED_URL =
  "https://lookerstudio.google.com/embed/reporting/7684bef7-840a-4a1b-8e7e-fc171e10c707/page/p_1vi9q4n31d"

const LOOKER_PUBLIC_URL =
  "https://lookerstudio.google.com/reporting/7684bef7-840a-4a1b-8e7e-fc171e10c707/page/p_1vi9q4n31d"

const IFRAME_TIMEOUT_MS = 15_000

export default function RHPage() {
  const [loading, setLoading] = useState(true)
  const [timedOut, setTimedOut] = useState(false)
  const [iframeKey, setIframeKey] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!loading) return
    setTimedOut(false)
    const t = setTimeout(() => setTimedOut(true), IFRAME_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [loading, iframeKey])

  function refresh() {
    setLoading(true)
    setIframeKey((k) => k + 1)
  }

  function openFullscreen() {
    if (!containerRef.current) return
    if (document.fullscreenElement) {
      document.exitFullscreen()
    } else {
      containerRef.current.requestFullscreen()
    }
  }

  return (
    <>
      <PageHeader>
        <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:px-6">
        <a href="/hub" className="text-[12px] text-zinc-500 transition-colors hover:text-zinc-200">
          Órbita
        </a>
        <span className="text-xs text-zinc-700">/</span>
        <span className="text-[12px] font-semibold tracking-tight text-zinc-200">RH</span>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={refresh}
            className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
            title="Atualizar dashboard"
            aria-label="Atualizar dashboard"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </button>
          <button
            onClick={openFullscreen}
            className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
            title="Tela cheia"
            aria-label="Abrir em tela cheia"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Expandir</span>
          </button>
          <a
            href={LOOKER_PUBLIC_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
          >
            <span>Looker</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
        </div>
      </PageHeader>

      <div className="relative mx-auto max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6">
      <p className="mb-6 text-[12.5px] text-zinc-500">
        Headcount, turnover e movimentação de pessoas — dashboard Looker Studio embutido.
      </p>

      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02] shadow-2xl backdrop-blur-sm"
      >
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 backdrop-blur-sm">
            <div className="flex max-w-sm flex-col items-center gap-3 px-6 text-center">
              {timedOut ? (
                <>
                  <p className="text-sm font-medium text-zinc-200">Looker Studio está demorando mais que o esperado.</p>
                  <p className="text-xs text-zinc-500">Pode ser bloqueio de terceiros do navegador ou indisponibilidade do Google.</p>
                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={refresh}
                      className="rounded-md border border-white/[0.08] bg-white/[0.02] px-3 py-1.5 text-[11px] text-zinc-300 transition-colors hover:bg-white/[0.04] hover:text-zinc-100"
                    >
                      Tentar novamente
                    </button>
                    <a
                      href={LOOKER_PUBLIC_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-200 transition-colors hover:bg-rose-500/20"
                    >
                      Abrir no Looker
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <RefreshCw className="h-6 w-6 animate-spin text-rose-400" />
                  <p className="text-sm text-zinc-400">Carregando dashboard...</p>
                </>
              )}
            </div>
          </div>
        )}

        <iframe
          key={iframeKey}
          src={LOOKER_EMBED_URL}
          className="block w-full bg-white"
          style={{ height: "calc(100vh - 160px)", minHeight: "900px" }}
          frameBorder={0}
          allowFullScreen
          sandbox="allow-storage-access-by-user-activation allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          onLoad={() => setLoading(false)}
          title="Dashboard RH — Looker Studio"
        />
      </div>

      <p className="mt-3 text-center text-[11px] text-zinc-600">
        Dados mantidos no Looker Studio
      </p>
      </div>
    </>
  )
}
