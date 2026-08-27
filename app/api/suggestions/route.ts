// GET /api/suggestions → top 5 perguntas únicas recentes do user (empty state).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { recentQuestions } from "@/lib/conversations/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ suggestions: [] })
  try {
    const suggestions = await recentQuestions(user.email, 5)
    return NextResponse.json({ suggestions, user_email: user.email })
  } catch (err) {
    return NextResponse.json(
      { suggestions: [], error: err instanceof Error ? err.message : "Erro" },
      { status: 200 }
    )
  }
}
