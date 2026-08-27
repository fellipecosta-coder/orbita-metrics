/**
 * Testes do roster (lib/types/roster.ts) — mirror de api/_lib/roster.py.
 */
import { describe, expect, it } from "vitest"
import {
  CLOSERS_AQUISICAO,
  GUARDIAS_ATM,
  GUARDIAS_MENTORIA,
  SDRS,
  ehCloserAquisicao,
  ehGuardia,
  ehInstitucional,
  ehSdr,
  papelDe,
} from "@/lib/types/roster"

describe("CLOSERS_AQUISICAO — allowlist canônica", () => {
  it("são exatamente 4 nomes", () => {
    expect(CLOSERS_AQUISICAO).toHaveLength(4)
  })

  it("inclui os 4 nomes do spec §A.1", () => {
    expect(CLOSERS_AQUISICAO).toContain("Helena Bracco")
    expect(CLOSERS_AQUISICAO).toContain("João Pedro Nunes")
    expect(CLOSERS_AQUISICAO).toContain("Marina Rocha")
    expect(CLOSERS_AQUISICAO).toContain("Júlia Rocha")
  })
})

describe("ehCloserAquisicao() — match tolerante", () => {
  it("aceita nomes exatos", () => {
    expect(ehCloserAquisicao("Helena Bracco")).toBe(true)
    expect(ehCloserAquisicao("Marina Rocha")).toBe(true)
  })

  it("case-insensitive", () => {
    expect(ehCloserAquisicao("HELENA BRACCO")).toBe(true)
    expect(ehCloserAquisicao("marina rocha")).toBe(true)
  })

  it("tolera ausência de acento", () => {
    expect(ehCloserAquisicao("Julia Rocha")).toBe(true)
    expect(ehCloserAquisicao("joao pedro nunes")).toBe(true)
  })

  it("rejeita null/undefined/string vazia", () => {
    expect(ehCloserAquisicao(null)).toBe(false)
    expect(ehCloserAquisicao(undefined)).toBe(false)
    expect(ehCloserAquisicao("")).toBe(false)
    expect(ehCloserAquisicao("   ")).toBe(false)
  })

  it("rejeita desconhecidos", () => {
    expect(ehCloserAquisicao("Random Person")).toBe(false)
    expect(ehCloserAquisicao("Rafael Duarte")).toBe(false) // liderança, não closer
  })

  it("aceita aliases curtos (forma usada no CRM Zoho)", () => {
    // ~52% das vendas no hub usam o primeiro nome — descoberto via
    // scripts/build_facts.py drift detection.
    expect(ehCloserAquisicao("Helena")).toBe(true)
    expect(ehCloserAquisicao("Marina")).toBe(true)
    expect(ehCloserAquisicao("Júlia")).toBe(true)
    expect(ehCloserAquisicao("Julia")).toBe(true)   // sem acento
    expect(ehCloserAquisicao("João Pedro")).toBe(true)
    expect(ehCloserAquisicao("Joao Pedro")).toBe(true) // sem acento
  })

  it("ex-closer só quando incluirEx=true", () => {
    expect(ehCloserAquisicao("Beatriz Kohl")).toBe(false)
    expect(ehCloserAquisicao("Beatriz Kohl", { incluirEx: true })).toBe(true)
  })
})

describe("ehSdr()", () => {
  it("aceita 5 SDRs", () => {
    SDRS.forEach((nome) => expect(ehSdr(nome)).toBe(true))
  })

  it("rejeita closers e liderança", () => {
    expect(ehSdr("Helena Bracco")).toBe(false)
    expect(ehSdr("Rafael Duarte")).toBe(false)
  })
})

describe("papelDe()", () => {
  it("retorna closer pros 4 nomes", () => {
    expect(papelDe("Helena Bracco")).toBe("closer")
  })

  it("retorna sdr pros 5", () => {
    expect(papelDe("Alice Moreno")).toBe("sdr")
  })

  it("retorna lideranca", () => {
    expect(papelDe("Rafael Duarte")).toBe("lideranca")
    expect(papelDe("Otávio Reis")).toBe("lideranca")
  })

  it("retorna guardia pros 18 da listagem oficial", () => {
    expect(papelDe("Celina")).toBe("guardia")
    expect(papelDe("Talita Marques")).toBe("guardia")
    expect(papelDe("Águeda Dorneles")).toBe("guardia")
    expect(papelDe("Tati Del Rio")).toBe("guardia")
    expect(papelDe("Amanda Bertoldi")).toBe("guardia")
    expect(papelDe("Viviane Rios")).toBe("guardia")
  })

  it("retorna 'ex' pra Letícia (saiu da empresa)", () => {
    expect(papelDe("Letícia Andrade")).toBe("ex")
  })

  it("retorna 'institucional' pra Órbita Suporte (conta bot Zoho)", () => {
    expect(papelDe("Órbita Suporte")).toBe("institucional")
  })

  it("retorna null pra desconhecido", () => {
    expect(papelDe("Random Person")).toBeNull()
    expect(papelDe(null)).toBeNull()
  })
})

describe("ehGuardia() — listagem oficial (Mentoria 15 + AUR 3)", () => {
  it("Mentoria tem 15 nomes", () => {
    expect(GUARDIAS_MENTORIA).toHaveLength(15)
  })

  it("AUR tem 3 nomes", () => {
    expect(GUARDIAS_ATM).toHaveLength(3)
  })

  it("reconhece todas Mentoria", () => {
    GUARDIAS_MENTORIA.forEach((nome) => expect(ehGuardia(nome)).toBe(true))
  })

  it("reconhece todas AUR", () => {
    GUARDIAS_ATM.forEach((nome) => expect(ehGuardia(nome)).toBe(true))
  })

  it("aliases curtos (CRM Zoho usa primeiro nome)", () => {
    expect(ehGuardia("Talita")).toBe(true)
    expect(ehGuardia("Águeda")).toBe(true)
    expect(ehGuardia("Meena Serrato")).toBe(true) // alias do nome canônico
  })

  it("não reconhece closer como guardia", () => {
    expect(ehGuardia("Helena Bracco")).toBe(false)
  })
})

describe("ehInstitucional() — conta bot Zoho", () => {
  it("Órbita Suporte = institucional", () => {
    expect(ehInstitucional("Órbita Suporte")).toBe(true)
  })

  it("Pessoa real ≠ institucional", () => {
    expect(ehInstitucional("Helena Bracco")).toBe(false)
    expect(ehInstitucional(null)).toBe(false)
  })
})
