"use client"

// Indicador "pensando" — orb premium com gradient cônico rotativo + 2 halos
// e um core animado por dentro. Sem ícone literal — a animação fala por si.
// Versão clean pra diretoria: nenhum nome de tool, duration ou trace.
//
// Mostra também: tempo decorrido ao vivo + estimativa baseada em histórico.

import { useEffect, useRef, useState } from "react"

interface Props {
  phrase: string
  // Aceitas pra compatibilidade com o stream do /api/chat mas não renderizadas.
  activeTools?: string[]
  thinking?: string
}

function fmtSec(ms: number): string {
  if (ms < 1000) return "0s"
  return `${Math.round(ms / 1000)}s`
}

export function ThinkingIndicator({ phrase }: Props) {
  const [visible, setVisible] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [avgMs, setAvgMs] = useState<number | null>(null)
  const startRef = useRef<number>(Date.now())

  // Fade-in
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 50)
    return () => clearTimeout(t)
  }, [])

  // Contador ao vivo (atualiza a cada 250ms pra ficar fluido)
  useEffect(() => {
    startRef.current = Date.now()
    const id = setInterval(() => {
      setElapsed(Date.now() - startRef.current)
    }, 250)
    return () => clearInterval(id)
  }, [])

  // Busca tempo médio uma vez na mount
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const r = await fetch("/api/chat/avg-latency", { cache: "no-store" })
        if (!r.ok) return
        const j = await r.json()
        if (!cancelled && j?.sampleSize > 0) setAvgMs(j.avgMs)
      } catch {
        /* silent */
      }
    })()
    return () => { cancelled = true }
  }, [])

  // Indicador relativo: verde se < avg, ambar se ~avg, rose se > avg+30%
  const overdue = avgMs !== null && elapsed > avgMs * 1.3
  const onPace = avgMs !== null && elapsed < avgMs

  return (
    <div
      className={`flex items-start gap-3 transition-opacity duration-300 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* Orb: 3 camadas (halo difuso, anel conic rotativo, core brilhante) */}
      <div className="relative mt-1 flex h-8 w-8 shrink-0 items-center justify-center">
        <span className="orb-halo absolute -inset-1 rounded-full blur-lg" />
        <span className="orb-conic absolute inset-0 rounded-full" />
        <span className="absolute inset-[3px] rounded-full bg-background" />
        <span className="orb-core absolute inset-[6px] rounded-full" />
        <span className="absolute inset-[7px] rounded-full bg-gradient-to-br from-white/40 via-transparent to-transparent" />
      </div>

      <div className="flex flex-col gap-0.5">
        <div className="thinking-shimmer text-[13px] font-medium">{phrase}</div>
        <div className="flex items-center gap-2 text-[10.5px] tabular-nums">
          <span className={onPace ? "text-emerald-300" : overdue ? "text-rose-300" : "text-zinc-400"}>
            {fmtSec(elapsed)}
          </span>
          {avgMs !== null && (
            <>
              <span className="text-zinc-700">·</span>
              <span className="text-zinc-500">
                média ~{fmtSec(avgMs)}
              </span>
            </>
          )}
        </div>
      </div>

      <style jsx>{`
        /* Anel cônico que gira */
        .orb-conic {
          background: conic-gradient(
            from 0deg,
            rgba(34, 211, 238, 0) 0%,
            rgba(34, 211, 238, 0.9) 18%,
            rgba(167, 139, 250, 0.95) 38%,
            rgba(244, 114, 182, 0.85) 55%,
            rgba(34, 211, 238, 0.6) 72%,
            rgba(34, 211, 238, 0) 100%
          );
          animation: orb-spin 2.6s linear infinite;
        }
        .orb-halo {
          background: radial-gradient(
            circle at 30% 30%,
            rgba(34, 211, 238, 0.35) 0%,
            rgba(167, 139, 250, 0.25) 45%,
            transparent 70%
          );
          animation: orb-halo-breath 3.2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        .orb-core {
          background: radial-gradient(
            circle at 35% 35%,
            rgba(255, 255, 255, 0.95) 0%,
            rgba(165, 243, 252, 0.85) 35%,
            rgba(167, 139, 250, 0.5) 75%,
            rgba(76, 29, 149, 0.2) 100%
          );
          box-shadow:
            0 0 12px rgba(34, 211, 238, 0.55),
            inset 0 0 8px rgba(167, 139, 250, 0.4);
          animation: orb-core-pulse 1.6s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        @keyframes orb-spin {
          to { transform: rotate(360deg); }
        }
        @keyframes orb-halo-breath {
          0%, 100% { transform: scale(0.95); opacity: 0.7; }
          50% { transform: scale(1.15); opacity: 1; }
        }
        @keyframes orb-core-pulse {
          0%, 100% { transform: scale(0.92); opacity: 0.92; }
          50% { transform: scale(1.05); opacity: 1; }
        }
        :global(.thinking-shimmer) {
          background: linear-gradient(
            90deg,
            rgb(161, 161, 170) 0%,
            rgb(245, 245, 245) 50%,
            rgb(161, 161, 170) 100%
          );
          background-size: 200% 100%;
          background-clip: text;
          -webkit-background-clip: text;
          color: transparent;
          animation: shimmer-text 2.4s linear infinite;
        }
        @keyframes shimmer-text {
          0% { background-position: 100% 0; }
          100% { background-position: -100% 0; }
        }
      `}</style>
    </div>
  )
}
