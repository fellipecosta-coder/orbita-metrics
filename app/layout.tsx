import type { Metadata } from "next"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { TooltipProvider } from "@/components/ui/tooltip"

// Tipografia: Geist Sans + Geist Mono — empacotados localmente (geist/font),
// sem dependência de rede. (IBM Plex via next/font/google não carregava neste
// ambiente e caía em Times serif; Geist é uma sans limpa fiel ao protótipo.)
import { ThemeProvider } from "@/components/providers/theme-provider"
import "./globals.css"

export const metadata: Metadata = {
  title: "Órbita Metrics",
  description:
    "A operacao do Grupo Órbita, em foco. Indicadores de cada area, ao alcance de uma decisao.",
  icons: { icon: "/logo-orbita.svg" },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
