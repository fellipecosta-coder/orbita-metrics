import * as React from "react"
import { cn } from "@/lib/utils"

interface PageHeaderProps {
  children: React.ReactNode
  className?: string
}

/**
 * Sticky page header com backdrop-blur — vira o "topo flutuante" de cada rota
 * conforme o usuário rola. Funciona porque o scroller é o <main> da shell;
 * `sticky top-0` se ancora no scroller mais próximo.
 *
 * Uso típico:
 *   <PageHeader>
 *     <div className="mx-auto max-w-[1440px] px-8 py-4 flex items-center gap-3">
 *       breadcrumb + ações
 *     </div>
 *   </PageHeader>
 *
 * O componente NÃO impõe max-w/padding internos — cada página decide o seu.
 */
export function PageHeader({ children, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        "sticky top-0 z-20",
        "border-b border-border/40",
        "bg-background/60 backdrop-blur-xl",
        "supports-[backdrop-filter]:bg-background/40",
        "transition-colors",
        className
      )}
    >
      {children}
    </div>
  )
}
