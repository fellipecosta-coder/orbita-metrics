export function ReportSection({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="mb-[26px] break-inside-avoid">
      <div className="mb-3.5 flex items-center gap-2.5">
        <span className="font-mono text-[9.5px] font-bold tracking-[0.1em] text-zinc-600">
          {String(number).padStart(2, "0")}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
          {title}
        </span>
        <div className="h-px flex-1 bg-white/[0.045]" />
      </div>
      {children}
    </section>
  )
}
