// Testes do withTrailingCache — função pura, sem rede.
// Garante que o 2º cache breakpoint multi-turn é colocado no lugar certo
// sem mutar a entrada nem corromper messages com tool_use blocks.

import { describe, it, expect } from "vitest"
import { withTrailingCache } from "@/lib/chat/cache-helpers"
import type { AIMessage } from "@/lib/ai"

function hasCacheControl(block: unknown): boolean {
  return (
    typeof block === "object" &&
    block !== null &&
    "cache_control" in block &&
    (block as { cache_control?: { type?: string } }).cache_control?.type ===
      "ephemeral"
  )
}

describe("withTrailingCache", () => {
  it("retorna idêntico quando messages.length < 2 (nada a cachear)", () => {
    const empty: AIMessage[] = []
    expect(withTrailingCache(empty)).toBe(empty)

    const single: AIMessage[] = [{ role: "user", content: "oi" }]
    expect(withTrailingCache(single)).toBe(single)
  })

  it("marca o último bloco da PENÚLTIMA mensagem (não a última)", () => {
    const messages: AIMessage[] = [
      { role: "user", content: "primeira" },
      { role: "assistant", content: "resposta" },
      { role: "user", content: "pergunta nova" },
    ]
    const out = withTrailingCache(messages)
    // penúltima = assistant "resposta"
    const penultima = out[1]
    expect(Array.isArray(penultima.content)).toBe(true)
    const blocks = penultima.content as Array<{ type: string; text?: string }>
    expect(hasCacheControl(blocks[blocks.length - 1])).toBe(true)

    // última NÃO recebe cache (ela é a pergunta atual)
    const ultima = out[2]
    if (typeof ultima.content === "string") {
      // converteu? não, deve ter ficado intocada
      expect(ultima.content).toBe("pergunta nova")
    } else {
      const lastBlocks = ultima.content as Array<unknown>
      expect(hasCacheControl(lastBlocks[lastBlocks.length - 1])).toBe(false)
    }
  })

  it("não muta o array de entrada (imutabilidade)", () => {
    const messages: AIMessage[] = [
      { role: "user", content: "primeira" },
      { role: "assistant", content: "resposta" },
    ]
    const originalRef = messages[0]
    const out = withTrailingCache(messages)
    expect(out).not.toBe(messages)
    expect(messages[0]).toBe(originalRef)
    expect(messages[1].content).toBe("resposta") // ainda string
  })

  it("converte content:string em [{type:'text',text}] e marca", () => {
    const messages: AIMessage[] = [
      { role: "user", content: "texto puro" },
      { role: "assistant", content: "outra coisa" },
    ]
    const out = withTrailingCache(messages)
    const blocks = out[0].content as Array<{ type: string; text: string }>
    expect(blocks).toHaveLength(1)
    expect(blocks[0].type).toBe("text")
    expect(blocks[0].text).toBe("texto puro")
    expect(hasCacheControl(blocks[0])).toBe(true)
  })

  it("preserva blocos existentes (tool_use/tool_result) e marca só o último", () => {
    const messages: AIMessage[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "vou consultar" },
          {
            type: "tool_use",
            id: "toolu_1",
            name: "get_metric",
            input: { metric: "receita_total" },
          },
        ] as never,
      },
      { role: "user", content: "novo turn" },
    ]
    const out = withTrailingCache(messages)
    const blocks = out[0].content as Array<{ type: string }>
    expect(blocks).toHaveLength(2)
    // primeiro bloco continua sem cache_control
    expect(hasCacheControl(blocks[0])).toBe(false)
    // segundo (último) ganhou cache_control
    expect(hasCacheControl(blocks[1])).toBe(true)
  })
})
