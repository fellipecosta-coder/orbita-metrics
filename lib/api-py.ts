// Helper pra chamar o backend FastAPI (api/v2.py).
//
// Em dev local: NEXT_PUBLIC_API_PY_URL=http://127.0.0.1:8787
// Em produção (Vercel): env vazia → URL relativa /api/v2/...
// (mesmo domain, função Python no mesmo deploy).

const BASE = (process.env.NEXT_PUBLIC_API_PY_URL ?? "").replace(/\/+$/, "")

export function apiPyUrl(path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`
  // Prefix sempre /api/v2 — bate com router prefix do FastAPI
  const full = p.startsWith("/api/v2") ? p : `/api/v2${p}`
  return `${BASE}${full}`
}

export async function apiPyGet<T = unknown>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const url = apiPyUrl(path)
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    throw new Error(`[apiPy] ${res.status} ${url} — ${body.slice(0, 200)}`)
  }
  return res.json() as Promise<T>
}
