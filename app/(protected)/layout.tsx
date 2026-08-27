// Auth gate server-side para todo o segmento (protected).
// proxy.ts ja redireciona desautenticados, mas este check fecha o gap
// caso o matcher do proxy nao cubra alguma rota futura, ou o cookie
// de sessao seja adulterado mas o decode passe — defesa em profundidade.

import { redirect } from "next/navigation"
import { getAuthUser } from "@/lib/auth/server"
import { ProtectedShell } from "./protected-shell"

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getAuthUser()
  if (!user) redirect("/login")
  return <ProtectedShell>{children}</ProtectedShell>
}
