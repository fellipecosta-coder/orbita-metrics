// Admin gate server-side: alem do auth herdado de (protected)/layout.tsx,
// restringe a roles admin/director/revops. O backend /api/admin/* ja faz
// o mesmo check; este aqui evita renderizar a UI pra quem nao tem acesso.

import { redirect } from "next/navigation"
import { getAuthUser } from "@/lib/auth/server"
import { AdminTabs } from "./admin-tabs"

const ADMIN_ROLES = ["admin", "director", "revops"] as const

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getAuthUser()
  if (!user) redirect("/login")
  if (!(ADMIN_ROLES as readonly string[]).includes(user.role)) {
    redirect("/chat?denied=admin")
  }
  return <AdminTabs>{children}</AdminTabs>
}
