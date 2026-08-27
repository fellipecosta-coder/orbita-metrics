export function AuroraBackground() {
  return (
    <>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="aurora-blob aurora-1" />
        <div className="aurora-blob aurora-2" />
        <div className="aurora-blob aurora-3" />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-grid" />
      <div className="spotlight" />
      <div className="noise-overlay" />
    </>
  )
}
