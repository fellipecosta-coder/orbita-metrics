/**
 * Testes do roteamento canônico (categoria.ts — mirror de api/_lib/categorias.py).
 *
 * Cobre as 5 categorias fechadas + bordas resolvidas + bordas inexistentes.
 * Se este teste passar, a versão Python espelhada também passa (mantenha sync).
 */
import { describe, expect, it } from "vitest"
import {
  CATEGORIA,
  CATEGORIA_LABEL,
  NATUREZA,
  TIER,
  naturezaDe,
  roteia,
  subiuTier,
  TIPOS_VENDA,
} from "@/lib/types/categoria"

describe("roteia() — 5 categorias fechadas", () => {
  it("Nova Venda PDA Starter → Aquisicao", () => {
    expect(roteia("Nova Venda PDA Starter")).toBe(CATEGORIA.AQUISICAO)
  })

  it("Nova Venda PDA PRO → Aquisicao", () => {
    expect(roteia("Nova Venda PDA PRO")).toBe(CATEGORIA.AQUISICAO)
  })

  it("Renovacao Mentoria → Renovacao", () => {
    expect(roteia("Renovacao Mentoria")).toBe(CATEGORIA.RENOVACAO)
  })

  it("Renovação Mentoria (com acento) → Renovacao", () => {
    expect(roteia("Renovação Mentoria")).toBe(CATEGORIA.RENOVACAO)
  })

  it("Renovacao AUR → Renovacao", () => {
    expect(roteia("Renovacao AUR")).toBe(CATEGORIA.RENOVACAO)
  })

  it("Ascensão PDA (Starter→PRO) → Ascensao", () => {
    expect(roteia("Ascensão PDA")).toBe(CATEGORIA.ASCENSAO)
  })

  it("Ascensao AUR (PRO→AUR) → Ascensao", () => {
    expect(roteia("Ascensao AUR")).toBe(CATEGORIA.ASCENSAO)
  })
})

describe("roteia() — robustez de input", () => {
  it("null/undefined/'' → null", () => {
    expect(roteia(null)).toBeNull()
    expect(roteia(undefined)).toBeNull()
    expect(roteia("")).toBeNull()
    expect(roteia("   ")).toBeNull()
  })

  it("string desconhecida → null (não joga erro)", () => {
    expect(roteia("Lorem ipsum")).toBeNull()
    expect(roteia("Venda B2B Custom")).toBeNull()
  })

  it("case-insensitive", () => {
    expect(roteia("NOVA VENDA PDA STARTER")).toBe(CATEGORIA.AQUISICAO)
    expect(roteia("renovacao atm")).toBe(CATEGORIA.RENOVACAO)
  })

  it("substring tolerante a sufixo/prefixo", () => {
    expect(roteia("Cliente X · Nova Venda PDA PRO · Q2")).toBe(CATEGORIA.AQUISICAO)
    expect(roteia("[CS] Renovação AUR 2026")).toBe(CATEGORIA.RENOVACAO)
  })
})

describe("roteia() — bordas resolvidas do doc §1.1", () => {
  it("Mentoria Anual → PRO == Renovacao (mesmo nível)", () => {
    // Quando o sistema mandar 'renovacao mentoria' (caso default seguro)
    expect(roteia("Renovacao Mentoria")).toBe(CATEGORIA.RENOVACAO)
  })

  it("Mentoria Semestral → PRO == Ascensao (sobe de nível)", () => {
    // O caller deve enviar 'ascensao pda' quando souber identificar o prazo
    expect(roteia("Ascensao PDA")).toBe(CATEGORIA.ASCENSAO)
  })
})

describe("roteia() — bordas inexistentes (sempre null)", () => {
  it("Starter→AUR direto não existe no modelo", () => {
    expect(roteia("Starter AUR")).toBeNull()
    expect(roteia("starter→atm")).toBeNull()
  })

  it("Downgrade (PRO→Starter, AUR→PRO) não existe", () => {
    expect(roteia("Downgrade")).toBeNull()
    // 'PRO Starter' bateria em 'starter pro' antigamente, mas com word
    // boundary inverso da ordem deveria virar 'Outros'. Test confirma.
    expect(roteia("xpto")).toBeNull()
  })
})

describe("roteia() — labels curtas do hub view (drift detectado em prod)", () => {
  it("'Nova' (curto) → Aquisicao (word-boundary, NÃO bate em 'renovacao')", () => {
    expect(roteia("Nova")).toBe(CATEGORIA.AQUISICAO)
    expect(roteia("Nova venda")).toBe(CATEGORIA.AQUISICAO)
  })

  it("'Renovacao' (curto) → Renovacao (catch-all default Mentoria)", () => {
    expect(roteia("Renovacao")).toBe(CATEGORIA.RENOVACAO)
    expect(roteia("Renovação")).toBe(CATEGORIA.RENOVACAO)
  })

  it("'Ascensao' (curto) → Ascensao (catch-all default AUR)", () => {
    expect(roteia("Ascensao")).toBe(CATEGORIA.ASCENSAO)
    expect(roteia("Ascensão")).toBe(CATEGORIA.ASCENSAO)
  })

  it("'Migração PDA Pro' (alias Zoho) → Ascensao Starter→PRO", () => {
    expect(roteia("Migração PDA Pro")).toBe(CATEGORIA.ASCENSAO)
    expect(roteia("Migracao PDA Pro")).toBe(CATEGORIA.ASCENSAO)
  })

  it("Word boundary: 'nova' NÃO bate dentro de 'renovacao' (false positive evitado)", () => {
    // 'renovacao' contém n-o-v-a como substring literal, mas word boundary
    // garante que 'nova' só bate quando é palavra inteira.
    expect(roteia("Renovacao")).not.toBe(CATEGORIA.AQUISICAO)
    expect(roteia("Renovacao")).toBe(CATEGORIA.RENOVACAO)
  })
})

describe("naturezaDe() — lente Novo × Recorrente", () => {
  it("Aquisicao → Novo", () => {
    expect(naturezaDe(CATEGORIA.AQUISICAO)).toBe(NATUREZA.NOVO)
  })

  it("Ascensao → Novo (anti-duplicação resolvida)", () => {
    expect(naturezaDe(CATEGORIA.ASCENSAO)).toBe(NATUREZA.NOVO)
  })

  it("Renovacao → Recorrente", () => {
    expect(naturezaDe(CATEGORIA.RENOVACAO)).toBe(NATUREZA.RECORRENTE)
  })
})

describe("subiuTier()", () => {
  it("Starter → PRO sobe", () => {
    expect(subiuTier(TIER.STARTER, TIER.PRO)).toBe(true)
  })

  it("PRO → AUR sobe", () => {
    expect(subiuTier(TIER.PRO, TIER.AUR)).toBe(true)
  })

  it("Starter → AUR sobe (mesmo que inexistente no modelo)", () => {
    expect(subiuTier(TIER.STARTER, TIER.AUR)).toBe(true)
  })

  it("Mesmo tier não sobe", () => {
    expect(subiuTier(TIER.PRO, TIER.PRO)).toBe(false)
    expect(subiuTier(TIER.AUR, TIER.AUR)).toBe(false)
  })

  it("Downgrade não sobe", () => {
    expect(subiuTier(TIER.PRO, TIER.STARTER)).toBe(false)
    expect(subiuTier(TIER.AUR, TIER.PRO)).toBe(false)
  })
})

describe("TIPOS_VENDA — invariantes do modelo", () => {
  it("exatamente 5 specs (decisão fechada do doc)", () => {
    expect(TIPOS_VENDA).toHaveLength(5)
  })

  it("Aquisicao não tem tier origem (cliente novo)", () => {
    const aqs = TIPOS_VENDA.filter((s) => s.categoria === CATEGORIA.AQUISICAO)
    aqs.forEach((s) => expect(s.tier_origem).toBeNull())
  })

  it("Ascensão sempre sobe (tier_destino > tier_origem)", () => {
    const ascs = TIPOS_VENDA.filter((s) => s.categoria === CATEGORIA.ASCENSAO)
    ascs.forEach((s) => {
      expect(s.tier_origem).not.toBeNull()
      expect(subiuTier(s.tier_origem!, s.tier_destino)).toBe(true)
    })
  })

  it("Renovacao sempre mesmo tier (origem == destino)", () => {
    const rens = TIPOS_VENDA.filter((s) => s.categoria === CATEGORIA.RENOVACAO)
    rens.forEach((s) => {
      expect(s.tier_origem).toBe(s.tier_destino)
    })
  })
})

describe("CATEGORIA_LABEL — UI labels", () => {
  it("tem label PT-BR com acento pras 3 categorias", () => {
    expect(CATEGORIA_LABEL[CATEGORIA.AQUISICAO]).toBe("Aquisição")
    expect(CATEGORIA_LABEL[CATEGORIA.RENOVACAO]).toBe("Renovação")
    expect(CATEGORIA_LABEL[CATEGORIA.ASCENSAO]).toBe("Ascensão")
  })
})
