"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, MicOff } from "lucide-react"

// Web Speech API typings (não nativos em todos TS configs)
type SpeechRecognitionEvent = {
  results: ArrayLike<{
    isFinal: boolean
    0: { transcript: string }
  }>
  resultIndex: number
}

interface SpeechRecognitionInstance {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: (e: SpeechRecognitionEvent) => void
  onerror: (e: { error: string }) => void
  onend: () => void
  start: () => void
  stop: () => void
}

interface Props {
  onTranscript: (text: string) => void
  disabled?: boolean
}

export function AudioInputButton({ onTranscript, disabled }: Props) {
  const [recording, setRecording] = useState(false)
  const [supported, setSupported] = useState(true)
  const [interim, setInterim] = useState("")
  const recRef = useRef<SpeechRecognitionInstance | null>(null)

  useEffect(() => {
    if (typeof window === "undefined") return
    const SR =
      // @ts-expect-error: web speech API ainda não tipada em DOM lib padrão
      window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!SR) {
      setSupported(false)
    }
  }, [])

  function start() {
    if (typeof window === "undefined") return
    const SR =
      // @ts-expect-error
      window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!SR) return

    const rec: SpeechRecognitionInstance = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = "pt-BR"

    let finalText = ""

    rec.onresult = (event) => {
      let local = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i]
        if (r.isFinal) {
          finalText += r[0].transcript
        } else {
          local += r[0].transcript
        }
      }
      setInterim(local)
    }
    rec.onerror = (e) => {
      console.warn("[SpeechRecognition] erro:", e.error)
      setRecording(false)
    }
    rec.onend = () => {
      const text = (finalText + " " + interim).trim()
      if (text) onTranscript(text)
      setInterim("")
      setRecording(false)
      recRef.current = null
    }
    rec.start()
    recRef.current = rec
    setRecording(true)
  }

  function stop() {
    recRef.current?.stop()
  }

  if (!supported) {
    return (
      <button
        type="button"
        disabled
        title="Áudio não suportado neste navegador. Use Chrome/Edge para Web Speech API."
        className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.02] text-zinc-700"
      >
        <MicOff className="h-3.5 w-3.5" />
      </button>
    )
  }

  return (
    <>
      <button
        type="button"
        onClick={recording ? stop : start}
        disabled={disabled}
        title={recording ? "Parar (Enter)" : "Falar (pt-BR)"}
        className={`flex h-7 w-7 items-center justify-center rounded-md transition-all ${
          recording
            ? "animate-pulse bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
            : "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200"
        } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
        aria-label={recording ? "Parar gravação" : "Iniciar gravação"}
      >
        <Mic className="h-3.5 w-3.5" />
      </button>
      {recording && interim && (
        <span className="ml-2 text-[10px] italic text-zinc-500">
          {interim.slice(0, 40)}…
        </span>
      )}
    </>
  )
}
