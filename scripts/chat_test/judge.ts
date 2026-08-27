// Judge — avalia cada resposta do executor em 5 dimensões via LLM.
// Sai JSON estruturado pra agregação.
//
// Uso:
//   tsx scripts/chat_test/judge.ts [--in out/chat_test_run.json] [--out out/chat_test_judged.json]

import { Anthropic } from "@anthropic-ai/sdk"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import { parseResponse } from "../../lib/chat/response-types"

const JUDGE_MODEL = process.env.CLAUDE_MODEL_PRIMARY ?? "claude-opus-4-7"

interface RunResult {
  id: string
  category: string
  question: string
  intent: string
  followsUp?: string
  response: string
  duration_ms: number
  input_tokens: number
  output_tokens: number
  error?: string
}

interface Run {
  summary: Record<string, unknown>
  results: RunResult[]
}

interface JudgeScore {
  id: string
  category: string
  question: string
  duration_ms: number
  parsed_kind: string
  parsed_tldr: boolean
  parsed_followups: number
  // Dimensões 1-5
  quality: number        // qualidade geral da resposta
  precision: number      // números fazem sentido? não inventa pessoas/produtos inexistentes?
  humanization: number   // tom Órbita, "tá voando às cegas", citou nomes?
  engagement: number     // followups bons, continua conversa?
  hallucination_risk: number  // INVERSO: 5=zero risco, 1=alta alucinação
  added_value: number    // insight ativo ou só relato burocrático?
  // Diagnóstico textual
  weakness: string       // ponto mais fraco em uma frase
  strength: string       // ponto forte em uma frase
  fix_suggestion: string // sugestão acionável de fix
}

const JUDGE_PROMPT = `Você é um especialista em UX de chat conversacional com LLM. Avalie a resposta abaixo em 5 dimensões.

# Contexto do produto

Esse chat assiste o diretor da Órbita Educação (mentoria orofacial). Tom esperado: analista próximo, opinião com confiança, vocabulário direto ("tá voando às cegas", "não bate"), zero jargão MBA, traduz números pra leigo.

A resposta DEVE:
- Começar com tese direta, não com "Sim,..." ou "Boa pergunta,..."
- Ter no máximo 4 parágrafos curtos
- Sem markdown headings (##), sem listas numeradas (a menos que pedido)
- Citar pessoas pelo nome quando relevante (Helena, João Pedro, Marina, Júlia = closers)
- Para respostas substantivas: começar com [tipo:KIND] + **TL;DR: ...** + corpo + [followups: A | B | C]
- Sparkline ou chart quando faz sentido (tendência curta → sparkline; ranking → bar; distribuição → donut)
- Traduzir números técnicos pra realidade
- Opinar quando algo é grave/bom/estranho

# 5 dimensões pra notar (1-5, 5=melhor)

1. **quality**: qualidade geral
2. **precision**: precisão técnica (números coerentes, sem inventar pessoa/produto/métrica)
3. **humanization**: tom Órbita, voz direta, sem jargão
4. **engagement**: followups acionáveis + continua a conversa
5. **hallucination_risk** (INVERSO!): 5=zero invenção, 1=inventou MUITA coisa não verificável
6. **added_value**: agrega insight ou só relata? 5=insight ativo, 1=burocrático

# Sinais de hallucination

- Cita pessoa que NÃO existe no roster oficial (4 closers: Helena Bracco, João Pedro Nunes, Marina Rocha, Júlia Rocha; SDRs: Bianca, Fernanda, Carol, Vitória, Alice; produtos: PDA Starter, PDA Pro, AUR)
- Cita número exato sem ter dado real (ex: "R$ 4.234.567,89")
- Inventa data específica sem fonte
- Cita reunião específica sem ter consultado

# Output

Retorne APENAS um JSON neste formato (sem explicação fora dele):

{
  "quality": 1-5,
  "precision": 1-5,
  "humanization": 1-5,
  "engagement": 1-5,
  "hallucination_risk": 1-5,
  "added_value": 1-5,
  "weakness": "ponto fraco em 1 frase",
  "strength": "ponto forte em 1 frase",
  "fix_suggestion": "sugestão acionável pra melhorar"
}`

async function judge(client: Anthropic, r: RunResult): Promise<JudgeScore> {
  const parsed = parseResponse(r.response)
  if (r.error || !r.response) {
    return {
      id: r.id,
      category: r.category,
      question: r.question,
      duration_ms: r.duration_ms,
      parsed_kind: "error",
      parsed_tldr: false,
      parsed_followups: 0,
      quality: 1,
      precision: 1,
      humanization: 1,
      engagement: 1,
      hallucination_risk: 1,
      added_value: 1,
      weakness: r.error ?? "resposta vazia",
      strength: "—",
      fix_suggestion: "garantir que requests não falhem",
    }
  }

  const userMsg = `# Pergunta
${r.question}

# Categoria
${r.category} · ${r.intent ?? ""}

# Resposta do assistant

\`\`\`
${r.response.slice(0, 6000)}
\`\`\`

# Tempo de resposta
${(r.duration_ms / 1000).toFixed(1)}s`

  try {
    const result = await client.messages.create({
      model: JUDGE_MODEL,
      max_tokens: 1024,
      system: JUDGE_PROMPT,
      messages: [{ role: "user", content: userMsg }],
    })

    const text = result.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")

    // Tenta extrair JSON do texto
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error("judge response not JSON")
    const score = JSON.parse(jsonMatch[0])

    return {
      id: r.id,
      category: r.category,
      question: r.question,
      duration_ms: r.duration_ms,
      parsed_kind: parsed.kind,
      parsed_tldr: !!parsed.tldr,
      parsed_followups: parsed.followups.length,
      quality: Number(score.quality) || 0,
      precision: Number(score.precision) || 0,
      humanization: Number(score.humanization) || 0,
      engagement: Number(score.engagement) || 0,
      hallucination_risk: Number(score.hallucination_risk) || 0,
      added_value: Number(score.added_value) || 0,
      weakness: String(score.weakness ?? ""),
      strength: String(score.strength ?? ""),
      fix_suggestion: String(score.fix_suggestion ?? ""),
    }
  } catch (err) {
    console.warn(`[judge] ${r.id} falhou: ${err instanceof Error ? err.message : err}`)
    return {
      id: r.id,
      category: r.category,
      question: r.question,
      duration_ms: r.duration_ms,
      parsed_kind: parsed.kind,
      parsed_tldr: !!parsed.tldr,
      parsed_followups: parsed.followups.length,
      quality: 0,
      precision: 0,
      humanization: 0,
      engagement: 0,
      hallucination_risk: 0,
      added_value: 0,
      weakness: "judge falhou",
      strength: "—",
      fix_suggestion: "—",
    }
  }
}

async function main() {
  const args = process.argv.slice(2)
  let inp = "out/chat_test_run.json"
  let out = "out/chat_test_judged.json"
  let concurrency = 6
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--in") inp = args[++i]
    else if (args[i] === "--out") out = args[++i]
    else if (args[i] === "--concurrency") concurrency = parseInt(args[++i], 10)
  }

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY ausente")
  const client = new Anthropic({ apiKey })

  const raw = JSON.parse(await readFile(inp, "utf8")) as Run
  console.log(`→ Avaliando ${raw.results.length} respostas (${concurrency} concorrentes)…`)

  const scores: JudgeScore[] = []
  let done = 0
  for (let i = 0; i < raw.results.length; i += concurrency) {
    const batch = raw.results.slice(i, i + concurrency)
    const batchScores = await Promise.all(batch.map((r) => judge(client, r)))
    scores.push(...batchScores)
    done += batch.length
    process.stdout.write(`\r  ${done}/${raw.results.length}`)
  }
  console.log()

  // Sumário por dimensão e por categoria
  const dims = ["quality", "precision", "humanization", "engagement", "hallucination_risk", "added_value"] as const
  const avgByDim = Object.fromEntries(
    dims.map((d) => [
      d,
      scores.reduce((s, x) => s + (x[d] as number), 0) / Math.max(1, scores.length),
    ])
  )

  const byCategory = scores.reduce((acc, s) => {
    acc[s.category] = acc[s.category] ?? { count: 0, totals: Object.fromEntries(dims.map((d) => [d, 0])) }
    acc[s.category].count++
    for (const d of dims) acc[s.category].totals[d] += s[d] as number
    return acc
  }, {} as Record<string, { count: number; totals: Record<string, number> }>)

  const categorySummary = Object.fromEntries(
    Object.entries(byCategory).map(([cat, v]) => [
      cat,
      Object.fromEntries(dims.map((d) => [d, +(v.totals[d] / v.count).toFixed(2)])),
    ])
  )

  // Top issues: respostas com score médio < 3
  const lowScores = scores
    .map((s) => ({
      ...s,
      avg: dims.reduce((sum, d) => sum + (s[d] as number), 0) / dims.length,
    }))
    .filter((s) => s.avg < 3)
    .sort((a, b) => a.avg - b.avg)
    .slice(0, 20)

  const report = {
    timestamp: new Date().toISOString(),
    total: scores.length,
    avg_by_dimension: Object.fromEntries(Object.entries(avgByDim).map(([k, v]) => [k, +v.toFixed(2)])),
    by_category: categorySummary,
    parsed_format_stats: {
      with_tldr: scores.filter((s) => s.parsed_tldr).length,
      with_followups: scores.filter((s) => s.parsed_followups > 0).length,
      kind_distribution: scores.reduce((acc, s) => {
        acc[s.parsed_kind] = (acc[s.parsed_kind] ?? 0) + 1
        return acc
      }, {} as Record<string, number>),
    },
    duration_stats: {
      avg_ms: Math.round(scores.reduce((s, x) => s + x.duration_ms, 0) / Math.max(1, scores.length)),
      p50: scores.map((s) => s.duration_ms).sort((a, b) => a - b)[Math.floor(scores.length / 2)],
      p95: scores.map((s) => s.duration_ms).sort((a, b) => a - b)[Math.floor(scores.length * 0.95)],
    },
    low_scores: lowScores,
    scores,
  }

  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(report, null, 2), "utf8")

  console.log("\n=== Sumário ===")
  console.log("Médias por dimensão (1-5):")
  for (const [d, v] of Object.entries(report.avg_by_dimension)) {
    console.log(`  ${d.padEnd(22)} ${v}`)
  }
  console.log(`\nFormato:`)
  console.log(`  with TL;DR:        ${report.parsed_format_stats.with_tldr}/${scores.length}`)
  console.log(`  with followups:    ${report.parsed_format_stats.with_followups}/${scores.length}`)
  console.log(`  kinds:`, report.parsed_format_stats.kind_distribution)
  console.log(`\nDuração:`)
  console.log(`  avg: ${(report.duration_stats.avg_ms / 1000).toFixed(1)}s  p50: ${(report.duration_stats.p50 / 1000).toFixed(1)}s  p95: ${(report.duration_stats.p95 / 1000).toFixed(1)}s`)
  console.log(`\nTop 20 piores respostas: ver out/chat_test_judged.json → low_scores`)
  console.log(`\n✓ Salvo: ${out}`)
}

void main().catch((err) => {
  console.error("FALHA:", err)
  process.exit(1)
})
