#!/usr/bin/env bash
# Bulk upload das env vars do .env.local pro projeto Vercel.
# Sobe pra preview (default) ou production (passe --prod).
#
# Uso:
#   ./scripts/upload-env-to-vercel.sh            # preview
#   ./scripts/upload-env-to-vercel.sh --prod     # production
#
# Vars excluídas (não devem ir pro Vercel):
#   - VERCEL_OIDC_TOKEN (autogerado pelo CLI a cada pull)
#   - DEV_BYPASS_AUTH   (NUNCA em ambiente compartilhado — bypassa auth)
#   - NEXT_PUBLIC_APP_URL (Vercel resolve automaticamente)

set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f .env.local ]]; then
  echo "❌ .env.local não encontrado" >&2; exit 1
fi

TARGET="preview"
if [[ "${1:-}" == "--prod" ]]; then
  TARGET="production"
fi

EXCLUDE=(VERCEL_OIDC_TOKEN DEV_BYPASS_AUTH NEXT_PUBLIC_APP_URL)

echo "📤 Upload para Vercel — target: $TARGET"
echo ""

count=0
while IFS='=' read -r key value; do
  # Pula linhas em branco, comentários, sem '='
  [[ -z "$key" || "$key" =~ ^# ]] && continue
  [[ -z "${value:-}" ]] && continue

  # Pula vars excluídas
  for excluded in "${EXCLUDE[@]}"; do
    if [[ "$key" == "$excluded" ]]; then
      echo "  ⏭️  $key (excluída)"
      continue 2
    fi
  done

  # Remove aspas externas do valor se houver
  value="${value%\"}"; value="${value#\"}"
  value="${value%\'}"; value="${value#\'}"

  echo "  📦 $key → $TARGET"
  # `printf '%s'` evita acrescentar newline ao valor
  printf '%s' "$value" | npx --yes vercel@latest env add "$key" "$TARGET" --force 2>&1 \
    | grep -vE "^(Vercel CLI|>|Adding|Saving)" || true
  count=$((count+1))
done < .env.local

echo ""
echo "✅ $count vars enviadas para $TARGET"
echo ""
echo "Próximo passo: trigger preview deploy"
echo "  npx vercel@latest --yes      # cria preview"
echo "  npx vercel@latest --prod     # production (cuidado)"
