// Sintetiza findings do judge num relatório markdown agrupado por
// categoria + lista de top issues acionáveis. Output: out/chat_test_report.md

import { readFile, writeFile } from "node:fs/promises"

interface JudgeScore {
  id: string
  category: string
  question: string
  duration_ms: number
  parsed_kind: string
  parsed_tldr: boolean
  parsed_followups: number
  quality: number
  precision: number
  humanization: number
  engagement: number
  hallucination_risk: number
  added_value: number
  weakness: string
  strength: string
  fix_suggestion: string
}

interface JudgeReport {
  timestamp: string
  total: number
  avg_by_dimension: Record<string, number>
  by_category: Record<string, Record<string, number>>
  parsed_format_stats: {
    with_tldr: number
    with_followups: number
    kind_distribution: Record<string, number>
  }
  duration_stats: { avg_ms: number; p50: number; p95: number }
  low_scores: Array<JudgeScore & { avg: number }>
  scores: JudgeScore[]
}

function bar(value: number, max = 5): string {
  const filled = Math.round((value / max) * 10)
  return "█".repeat(filled) + "░".repeat(10 - filled)
}

async function main() {
  const args = process.argv.slice(2)
  let inp = "out/chat_test_judged.json"
  let out = "out/chat_test_report.md"
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--in") inp = args[++i]
    else if (args[i] === "--out") out = args[++i]
  }

  const data = JSON.parse(await readFile(inp, "utf8")) as JudgeReport

  const lines: string[] = []
  lines.push(`# Relatório de Qualidade do Chat — ${data.timestamp.slice(0, 10)}`)
  lines.push("")
  lines.push(`Avaliadas: **${data.total} respostas** · médias por dimensão (1-5):`)
  lines.push("")

  for (const [dim, value] of Object.entries(data.avg_by_dimension)) {
    lines.push(`- **${dim.padEnd(20)}** ${bar(value)} ${value.toFixed(2)}`)
  }

  lines.push("")
  lines.push(`## Formato`)
  lines.push("")
  lines.push(`- TL;DR emitido: **${data.parsed_format_stats.with_tldr}/${data.total}** (${((data.parsed_format_stats.with_tldr / data.total) * 100).toFixed(0)}%)`)
  lines.push(`- Followups emitidos: **${data.parsed_format_stats.with_followups}/${data.total}** (${((data.parsed_format_stats.with_followups / data.total) * 100).toFixed(0)}%)`)
  lines.push(`- Distribuição de kinds:`)
  for (const [k, v] of Object.entries(data.parsed_format_stats.kind_distribution).sort((a, b) => b[1] - a[1])) {
    lines.push(`  - \`${k}\`: ${v}`)
  }

  lines.push("")
  lines.push(`## Performance`)
  lines.push("")
  lines.push(`- avg: **${(data.duration_stats.avg_ms / 1000).toFixed(1)}s**`)
  lines.push(`- p50: ${(data.duration_stats.p50 / 1000).toFixed(1)}s`)
  lines.push(`- p95: ${(data.duration_stats.p95 / 1000).toFixed(1)}s`)

  lines.push("")
  lines.push(`## Médias por categoria`)
  lines.push("")
  lines.push(`| Categoria | n | qual | prec | human | engag | halluc⁻¹ | val |`)
  lines.push(`|---|---:|---:|---:|---:|---:|---:|---:|`)
  for (const [cat, dims] of Object.entries(data.by_category)) {
    const n = data.scores.filter((s) => s.category === cat).length
    lines.push(
      `| ${cat} | ${n} | ${dims.quality?.toFixed(1) ?? "—"} | ${dims.precision?.toFixed(1) ?? "—"} | ${dims.humanization?.toFixed(1) ?? "—"} | ${dims.engagement?.toFixed(1) ?? "—"} | ${dims.hallucination_risk?.toFixed(1) ?? "—"} | ${dims.added_value?.toFixed(1) ?? "—"} |`
    )
  }

  lines.push("")
  lines.push(`## Top issues (respostas com score médio < 3)`)
  lines.push("")
  if (data.low_scores.length === 0) {
    lines.push(`✓ nenhuma resposta com score crítico (todas ≥3 em média)`)
  } else {
    lines.push(`Total críticas: **${data.low_scores.length}**`)
    lines.push("")
    for (const s of data.low_scores.slice(0, 15)) {
      lines.push(`### \`${s.id}\` (${s.category}, avg ${s.avg.toFixed(2)})`)
      lines.push(`> ${s.question}`)
      lines.push("")
      lines.push(`- **fraqueza**: ${s.weakness}`)
      lines.push(`- **força**: ${s.strength}`)
      lines.push(`- **fix sugerido**: ${s.fix_suggestion}`)
      lines.push("")
    }
  }

  lines.push("")
  lines.push(`## Padrões a corrigir (agrupados)`)
  lines.push("")

  // Agrupa fix_suggestions repetidos (substring match) pra detectar padrão
  const fixes = data.scores
    .filter((s) => (s.quality + s.engagement + s.humanization + s.added_value) / 4 < 4)
    .map((s) => s.fix_suggestion.toLowerCase())
    .filter((f) => f.length > 5)

  const commonKeywords = [
    "tldr", "tl;dr", "follow", "tipo:", "sparkline", "chart",
    "numero", "número", "nome", "tradução", "tradu",
    "headings", "markdown", "callout", "tool", "humaniz",
    "engajamento", "engaj", "insight", "opinião", "opiniao",
    "abertura", "tese", "personalidade",
  ]
  const matched = commonKeywords.map((kw) => ({
    keyword: kw,
    count: fixes.filter((f) => f.includes(kw)).length,
  }))
    .filter((m) => m.count >= 3)
    .sort((a, b) => b.count - a.count)

  if (matched.length === 0) {
    lines.push(`(sem padrões claros — issues isolados)`)
  } else {
    lines.push(`Keywords frequentes nos fix-suggestions:`)
    lines.push("")
    for (const m of matched) {
      lines.push(`- \`${m.keyword}\`: aparece em **${m.count}** sugestões`)
    }
  }

  await writeFile(out, lines.join("\n"), "utf8")
  console.log(`✓ Relatório: ${out}`)
  console.log("")
  console.log(lines.slice(0, 30).join("\n"))
}

void main().catch((err) => {
  console.error("FALHA:", err)
  process.exit(1)
})
