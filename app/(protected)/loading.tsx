// Suspense boundary default das rotas (protected). Next 15 mostra
// automaticamente durante navegação enquanto o page.tsx hidrata.

import { LoadingScreen } from "@/components/layout/loading-screen"

export default function Loading() {
  return <LoadingScreen variant="default" />
}
