// Sanity test dos YAMLs em contexto/metricas/.
//
// Garante que TODOS parsam e têm os campos obrigatórios — evita
// regressão silenciosa quando alguém adiciona um YAML quebrado.

import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { load as parse } from "js-yaml"

const METRICS_DIR = resolve(__dirname, "..", "..", "contexto", "metricas")

function listYamls(): string[] {
  return readdirSync(METRICS_DIR)
    .filter((f) => f.endsWith(".yaml") && !f.startsWith("_"))
    .sort()
}

describe("YAMLs de métricas", () => {
  it("pasta contexto/metricas/ existe", () => {
    expect(existsSync(METRICS_DIR)).toBe(true)
  })

  it("há ao menos 5 métricas declaradas", () => {
    expect(listYamls().length).toBeGreaterThanOrEqual(5)
  })

  it("todos os YAMLs parsam sem erro e têm sql_template", () => {
    for (const f of listYamls()) {
      const raw = readFileSync(join(METRICS_DIR, f), "utf-8")
      let data: Record<string, unknown> = {}
      expect(() => {
        data = parse(raw) as Record<string, unknown>
      }, `${f} deve parsear`).not.toThrow()
      expect(data, `${f}: deve ter sql_template`).toHaveProperty("sql_template")
      expect(data, `${f}: deve ter metric`).toHaveProperty("metric")
      expect(typeof data.sql_template, `${f}: sql_template deve ser string`).toBe(
        "string"
      )
    }
  })

  it("nenhum sql_template tem INSERT/UPDATE/DELETE/DROP (read-only)", () => {
    const DESTRUCTIVE = /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE)\b/i
    for (const f of listYamls()) {
      const raw = readFileSync(join(METRICS_DIR, f), "utf-8")
      const data = parse(raw) as { sql_template?: string }
      expect(
        DESTRUCTIVE.test(data.sql_template ?? ""),
        `${f}: sql_template tem comando destrutivo`
      ).toBe(false)
    }
  })

  it("nomes dos arquivos batem com o campo 'metric' interno", () => {
    for (const f of listYamls()) {
      const raw = readFileSync(join(METRICS_DIR, f), "utf-8")
      const data = parse(raw) as { metric?: string }
      const fileSlug = f.replace(/\.yaml$/, "")
      expect(data.metric, `${f}: metric field deve bater com nome do arquivo`).toBe(
        fileSlug
      )
    }
  })
})
