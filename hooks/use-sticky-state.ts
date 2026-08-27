"use client"

// SSR-safe: SEMPRE renderiza com defaultValue na primeira passada (server + client),
// e só lê o localStorage depois de hidratar. Caso contrário gera hydration mismatch
// (server vê window=undefined → default; client vê valor salvo → divergem).

import { useState, useEffect } from "react"

export function useStickyState<T>(key: string, defaultValue: T) {
  const [value, setValue] = useState<T>(defaultValue)
  const [hydrated, setHydrated] = useState(false)

  // Após mount: ler localStorage e atualizar (se houver valor salvo)
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(key)
      if (stored !== null) setValue(JSON.parse(stored) as T)
    } catch { /* ignore */ }
    setHydrated(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Persistir só depois da hidratação inicial pra não escrever default por cima
  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(key, JSON.stringify(value))
    } catch { /* ignore */ }
  }, [key, value, hydrated])

  return [value, setValue] as const
}
