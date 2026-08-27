import { createServerClient } from "@supabase/ssr"
import { cookies } from "next/headers"
import { NextResponse, type NextRequest } from "next/server"

const ALLOWED_DOMAINS = ["@orbitaedu.com.br", "@parceiroestrategia.com.br"]

function isAllowedDomain(email: string): boolean {
  return ALLOWED_DOMAINS.some((domain) => email.endsWith(domain))
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get("code")

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin

  if (!code) {
    return NextResponse.redirect(`${appUrl}/login?error=no_code`)
  }

  const cookieStore = await cookies()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        },
      },
    }
  )

  const { error } = await supabase.auth.exchangeCodeForSession(code)

  if (error) {
    return NextResponse.redirect(`${appUrl}/login?error=auth_failed`)
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user?.email || !isAllowedDomain(user.email)) {
    await supabase.auth.signOut()
    return NextResponse.redirect(`${appUrl}/login?error=domain_restricted`)
  }

  return NextResponse.redirect(appUrl)
}
