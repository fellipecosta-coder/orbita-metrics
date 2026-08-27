// Testes do apiPyUrl — função pura que constrói URL pro FastAPI.
//
// Em dev: NEXT_PUBLIC_API_PY_URL=http://127.0.0.1:8787  → URL absoluta
// Em prod (Vercel): env vazia → URL relativa (mesmo domain)

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

const ORIGINAL_URL = process.env.NEXT_PUBLIC_API_PY_URL

async function importFresh() {
  vi.resetModules()
  return import("@/lib/api-py")
}

describe("apiPyUrl", () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_API_PY_URL
  })
  afterEach(() => {
    if (ORIGINAL_URL === undefined) {
      delete process.env.NEXT_PUBLIC_API_PY_URL
    } else {
      process.env.NEXT_PUBLIC_API_PY_URL = ORIGINAL_URL
    }
  })

  it("prepende /api/v2 quando path não começa com /api/v2", async () => {
    const { apiPyUrl } = await importFresh()
    expect(apiPyUrl("/aquisicao-global")).toBe("/api/v2/aquisicao-global")
    expect(apiPyUrl("marketing")).toBe("/api/v2/marketing")
    expect(apiPyUrl("/health?x=1")).toBe("/api/v2/health?x=1")
  })

  it("não duplica /api/v2 quando path já tem", async () => {
    const { apiPyUrl } = await importFresh()
    expect(apiPyUrl("/api/v2/health")).toBe("/api/v2/health")
    expect(apiPyUrl("/api/v2/metrics/receita_total?periodo=mtd")).toBe(
      "/api/v2/metrics/receita_total?periodo=mtd"
    )
  })

  it("em dev (env set) usa URL absoluta", async () => {
    process.env.NEXT_PUBLIC_API_PY_URL = "http://127.0.0.1:8787"
    const { apiPyUrl } = await importFresh()
    expect(apiPyUrl("/aquisicao-global")).toBe(
      "http://127.0.0.1:8787/api/v2/aquisicao-global"
    )
  })

  it("strip de trailing slash na BASE pra não duplicar", async () => {
    process.env.NEXT_PUBLIC_API_PY_URL = "http://127.0.0.1:8787/"
    const { apiPyUrl } = await importFresh()
    expect(apiPyUrl("/health")).toBe("http://127.0.0.1:8787/api/v2/health")
  })
})
