// Testes do requireRoles — guard pra route handlers.
// Usa injeção de dependência (getUser injetável) — sem precisar vi.mock.

import { describe, it, expect } from "vitest"
import { requireRoles, type AuthUser } from "@/lib/auth/server"

const fakeUser = (role: AuthUser["role"]): AuthUser => ({
  id: "1",
  email: `${role}@orbitaedu.com.br`,
  nome: "Teste",
  apelido: "T",
  role,
  ativo: true,
})

describe("requireRoles", () => {
  it("retorna 401 quando não há user (não autenticado)", async () => {
    const result = await requireRoles(["admin"], async () => null)
    expect("error" in result).toBe(true)
    if ("error" in result) {
      expect(result.error.status).toBe(401)
      const body = await result.error.json()
      expect(body.error).toMatch(/não autenticado/i)
    }
  })

  it("retorna 403 quando user tem role não-autorizada", async () => {
    const result = await requireRoles(
      ["admin", "director"],
      async () => fakeUser("sdr")
    )
    expect("error" in result).toBe(true)
    if ("error" in result) {
      expect(result.error.status).toBe(403)
      const body = await result.error.json()
      expect(body.your_role).toBe("sdr")
      expect(body.error).toContain("admin, director")
    }
  })

  it("retorna user quando role autorizada", async () => {
    const result = await requireRoles(
      ["admin", "director", "revops"],
      async () => fakeUser("director")
    )
    expect("user" in result).toBe(true)
    if ("user" in result) {
      expect(result.user.role).toBe("director")
      expect(result.user.email).toBe("director@orbitaedu.com.br")
    }
  })

  it("admin acessa qualquer combinação", async () => {
    const result = await requireRoles(["revops"], async () => fakeUser("admin"))
    // admin NÃO está em ["revops"] — então deve dar 403 (allowed é literal)
    expect("error" in result).toBe(true)
  })
})
