#!/bin/bash
# Pipeline completo: executor -> judge -> synthesize.
# Roda uma iteração do teste e gera relatório.
#
# Uso:
#   bash scripts/chat_test/run.sh [iteration_label] [--limit N]

set -e
cd "$(dirname "$0")/../.."

# Carrega env
set -a
source .env.local
set +a

LABEL="${1:-run}"
ARGS_PASSTHROUGH="${@:2}"

OUT_RUN="out/chat_test_${LABEL}_run.json"
OUT_JUDGED="out/chat_test_${LABEL}_judged.json"
OUT_REPORT="out/chat_test_${LABEL}_report.md"

echo "════════════════════════════════════════════════════════════"
echo "  Iteração: ${LABEL}"
echo "════════════════════════════════════════════════════════════"

echo ""
echo "→ FASE 1/3: Executor (gera respostas)"
npx -y tsx scripts/chat_test/executor.ts --concurrency 8 --out "${OUT_RUN}" ${ARGS_PASSTHROUGH}

echo ""
echo "→ FASE 2/3: Judge (avalia respostas)"
npx -y tsx scripts/chat_test/judge.ts --in "${OUT_RUN}" --out "${OUT_JUDGED}" --concurrency 8

echo ""
echo "→ FASE 3/3: Synthesize (relatório markdown)"
npx -y tsx scripts/chat_test/synthesize.ts --in "${OUT_JUDGED}" --out "${OUT_REPORT}"

echo ""
echo "════════════════════════════════════════════════════════════"
echo "  ✓ Iteração ${LABEL} completa"
echo "  Relatório: ${OUT_REPORT}"
echo "════════════════════════════════════════════════════════════"
