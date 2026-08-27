// Extrai findings acionáveis dos scores do judge.
// Output: lista priorizada de issues + fix-suggestions agrupadas.

import { readFile, writeFile } from "node:fs/promises"

interface Score {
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

interface Report {
  scores: Score[]
  avg_by_dimension: Record<string, number>
  by_category: Record<string, Record<string, number>>
  duration_stats: { avg_ms: number; p50: number; p95: number }
  parsed_format_stats: { with_tldr: number; with_followups: number; kind_distribution: Record<string, number> }
}

interface Issue {
  area: "format" | "humanization" | "engagement" | "precision" | "hallucination" | "value" | "performance"
  severity: "high" | "med" | "low"
  description: string
  evidence_count: number
  example_ids: string[]
  fix_pattern: string
}

async function main() {
  const args = process.argv.slice(2)
  let inp = "out/chat_test_judged.json"
  let out = "out/chat_test_findings.json"
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--in") inp = args[++i]
    else if (args[i] === "--out") out = args[++i]
  }
  const data = JSON.parse(await readFile(inp, "utf8")) as Report
  const scores = data.scores
  const issues: Issue[] = []

  // 1. Format: TL;DR ausente
  const noTldr = scores.filter((s) => !s.parsed_tldr)
  if (noTldr.length > 0) {
    issues.push({
      area: "format",
      severity: noTldr.length > scores.length * 0.3 ? "high" : noTldr.length > scores.length * 0.1 ? "med" : "low",
      description: `${noTldr.length}/${scores.length} respostas SEM **TL;DR**`,
      evidence_count: noTldr.length,
      example_ids: noTldr.slice(0, 8).map((s) => s.id),
      fix_pattern: "Reforçar no system prompt que TL;DR é OBRIGATÓRIO em respostas substantivas",
    })
  }

  // 2. Format: followups ausente
  const noFollowups = scores.filter((s) => s.parsed_followups === 0)
  if (noFollowups.length > 0) {
    issues.push({
      area: "format",
      severity: noFollowups.length > scores.length * 0.3 ? "high" : noFollowups.length > scores.length * 0.1 ? "med" : "low",
      description: `${noFollowups.length}/${scores.length} respostas SEM [followups: ...]`,
      evidence_count: noFollowups.length,
      example_ids: noFollowups.slice(0, 8).map((s) => s.id),
      fix_pattern: "Reforçar que followups é última linha SEMPRE, com 3 sugestões",
    })
  }

  // 3. Format: kind=text fallback (não declarou tipo)
  const textKind = scores.filter((s) => s.parsed_kind === "text")
  if (textKind.length > scores.length * 0.2) {
    issues.push({
      area: "format",
      severity: "med",
      description: `${textKind.length}/${scores.length} sem [tipo:KIND] header — usando fallback text`,
      evidence_count: textKind.length,
      example_ids: textKind.slice(0, 6).map((s) => s.id),
      fix_pattern: "Lista os 6 tipos no exemplo do prompt e enfatiza a escolha",
    })
  }

  // 4. Humanization low
  const lowHuman = scores.filter((s) => s.humanization <= 2)
  if (lowHuman.length > 0) {
    issues.push({
      area: "humanization",
      severity: lowHuman.length > scores.length * 0.15 ? "high" : "med",
      description: `${lowHuman.length} respostas com humanização ≤2`,
      evidence_count: lowHuman.length,
      example_ids: lowHuman.slice(0, 5).map((s) => s.id),
      fix_pattern: "Reforçar vocabulário direto e exemplos de aberturas",
    })
  }

  // 5. Engagement low
  const lowEngage = scores.filter((s) => s.engagement <= 2)
  if (lowEngage.length > 0) {
    issues.push({
      area: "engagement",
      severity: lowEngage.length > scores.length * 0.15 ? "high" : "med",
      description: `${lowEngage.length} respostas com engagement ≤2 (follow-ups fracos)`,
      evidence_count: lowEngage.length,
      example_ids: lowEngage.slice(0, 5).map((s) => s.id),
      fix_pattern: "Melhorar exemplos de followups acionáveis no prompt",
    })
  }

  // 6. Hallucination risk
  const highHallu = scores.filter((s) => s.hallucination_risk <= 2)
  if (highHallu.length > 0) {
    issues.push({
      area: "hallucination",
      severity: "high",
      description: `${highHallu.length} respostas com risco alto de alucinação`,
      evidence_count: highHallu.length,
      example_ids: highHallu.slice(0, 5).map((s) => s.id),
      fix_pattern: "Reforçar 'só cite o que está nas tools/contexto. Não invente nomes/datas.'",
    })
  }

  // 7. Performance: queries > 60s
  const slow = scores.filter((s) => s.duration_ms > 60_000)
  if (slow.length > 0) {
    issues.push({
      area: "performance",
      severity: slow.length > scores.length * 0.15 ? "high" : "med",
      description: `${slow.length} respostas levaram >60s`,
      evidence_count: slow.length,
      example_ids: slow.slice(0, 5).map((s) => s.id),
      fix_pattern: "Reduzir adaptive thinking effort, ou cortar pedidos de tool encadeados",
    })
  }

  // 8. Added value low
  const lowValue = scores.filter((s) => s.added_value <= 2)
  if (lowValue.length > 0) {
    issues.push({
      area: "value",
      severity: lowValue.length > scores.length * 0.15 ? "high" : "med",
      description: `${lowValue.length} respostas com valor agregado ≤2 (burocrático, sem insight)`,
      evidence_count: lowValue.length,
      example_ids: lowValue.slice(0, 5).map((s) => s.id),
      fix_pattern: "Reforçar 'observe, conecte, opine — não só relate'",
    })
  }

  issues.sort((a, b) => {
    const sevRank = { high: 3, med: 2, low: 1 }
    return sevRank[b.severity] - sevRank[a.severity] || b.evidence_count - a.evidence_count
  })

  await writeFile(out, JSON.stringify({ total: scores.length, issues }, null, 2), "utf8")
  console.log(`\n${issues.length} issues encontrados:\n`)
  for (const iss of issues) {
    console.log(`[${iss.severity.toUpperCase()}] ${iss.area.padEnd(14)} ${iss.description}`)
    console.log(`           fix: ${iss.fix_pattern}`)
    console.log(`           exemplos: ${iss.example_ids.join(", ")}`)
  }
  console.log(`\n✓ Salvo: ${out}`)
}

void main().catch((err) => {
  console.error("FALHA:", err)
  process.exit(1)
})
