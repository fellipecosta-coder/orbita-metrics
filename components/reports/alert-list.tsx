// AlertList — lista de alertas com borda lateral colorida (ref: model-reports.jsx AlertList).

export interface AlertItem {
  text: string
  severidade?: "alta" | "media" | "baixa"
}

const COLOR: Record<NonNullable<AlertItem["severidade"]>, string> = {
  alta: "#ef4444",
  media: "#f59e0b",
  baixa: "#22c55e",
}

export function AlertList({ items }: { items: AlertItem[] }) {
  if (items.length === 0) {
    return <p className="text-[12px] text-zinc-600">Nenhum alerta no período.</p>
  }
  return (
    <div className="flex flex-col gap-2">
      {items.map((a, i) => {
        const c = COLOR[a.severidade ?? "media"]
        return (
          <div
            key={i}
            className="rounded-r-[10px] py-2.5 pl-3.5 pr-3"
            style={{ borderLeft: `2px solid ${c}88`, background: `${c}0c` }}
          >
            <p className="text-[12.5px] leading-relaxed text-zinc-200">{a.text}</p>
          </div>
        )
      })}
    </div>
  )
}
