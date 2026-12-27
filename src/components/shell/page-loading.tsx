import { LogoMark } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/misc";

/**
 * Shown the moment you open a page, while its data loads: the logo bobs over a
 * shimmering outline of a typical page (title, hero panel, tiles, a list).
 */
export function PageLoading() {
  return (
    <div role="status" aria-live="polite" className="animate-rise-in">
      <span className="sr-only">Loading</span>
      <div className="mb-8 space-y-3">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-8 w-72 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <section className="hero-on-dark relative mb-6 overflow-hidden rounded-3xl bg-hero p-6 sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -top-28 -right-24 size-72 rounded-full bg-[#0a6bf0] opacity-45" />
        <div className="relative flex flex-wrap items-center gap-6">
          <div className="flex size-26 shrink-0 items-center justify-center rounded-full border-[9px] border-white/15">
            <LogoMark className="animate-logo-bob h-9 w-auto" />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <Skeleton className="h-6 w-44 rounded-full" />
            <Skeleton className="h-9 w-64 max-w-full" />
            <Skeleton className="h-4 w-52 max-w-full" />
          </div>
        </div>
      </section>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 rounded-3xl border border-card-border bg-surface p-5 shadow-card">
            <Skeleton className="size-10 rounded-xl" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="space-y-4 rounded-3xl border border-card-border bg-surface p-6 shadow-card">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
