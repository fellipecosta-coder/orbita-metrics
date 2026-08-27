import { PageTransition } from "@/components/layout/page-transition"

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <PageTransition
      as="main"
      scroller
      className="h-screen overflow-y-auto bg-background"
    >
      {children}
    </PageTransition>
  )
}
