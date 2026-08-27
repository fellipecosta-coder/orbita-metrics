interface KpiItem {
  label: string
  value: string
  delta?: string
  deltaPositive?: boolean
  accentColor: string
}

export function KpiGrid({ items }: { items: KpiItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-xl border border-white/[0.06] bg-gradient-to-br from-white/[0.03] to-white/[0.01] p-4 border-t-2"
          style={{ borderTopColor: item.accentColor }}
        >
          <div className="text-[9px] font-semibold uppercase tracking-[0.18em] text-zinc-500 mb-2">
            {item.label}
          </div>
          <div className="text-[22px] font-bold tabular-nums tracking-tight text-zinc-100">
            {item.value}
          </div>
          {item.delta && (
            <div
              className="mt-1 text-[11px] font-medium tabular-nums"
              style={{ color: item.deltaPositive ? "#22c55e" : "#ef4444" }}
            >
              {item.delta}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
