"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { FunnelStep, FunnelConversion } from "@/lib/types"

export function FunnelChart({ data, conversions }: { data: FunnelStep[]; conversions: FunnelConversion[] }) {
  if (!data.length) return null
  const max = Math.max(...data.map(d => d.value), 1)

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Funil de Vendas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {data.map((step, i) => {
          const width = Math.max((step.value / max) * 100, 8)
          const conv = conversions[i - 1]
          return (
            <div key={step.name}>
              {conv && (
                <div className="text-center py-0.5 text-xs">
                  <span className={`font-semibold ${conv.rate >= 50 ? "text-chart-3" : conv.rate >= 25 ? "text-chart-4" : "text-primary"}`}>
                    {conv.rate}%
                  </span>
                  <span className="text-muted-foreground ml-1">{conv.from} → {conv.to}</span>
                </div>
              )}
              <div className="flex items-center gap-3">
                <span className="w-28 text-xs text-muted-foreground font-medium">{step.name}</span>
                <div className="flex-1 bg-primary/10 rounded-md h-9 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-primary to-primary/70 rounded-md flex items-center px-3 transition-all duration-700"
                    style={{ width: `${width}%`, minWidth: 60 }}>
                    <span className="text-xs font-semibold text-white whitespace-nowrap">
                      {step.value.toLocaleString("pt-BR")}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
