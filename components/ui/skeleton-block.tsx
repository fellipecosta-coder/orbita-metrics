import { cn } from "@/lib/utils"

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />
}

export function SkeletonCard() {
  return (
    <div className="rounded-lg border border-border bg-card p-6 space-y-3">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-8 w-36" />
      <Skeleton className="h-3 w-40" />
    </div>
  )
}

export function SkeletonHub() {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="px-8 py-5 flex items-center justify-between">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-48" />
      </header>
      <main className="flex-1 px-8 pb-8 flex items-center justify-center">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl w-full">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </main>
    </div>
  )
}

export function SkeletonMetrics() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex justify-between py-1.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  )
}
