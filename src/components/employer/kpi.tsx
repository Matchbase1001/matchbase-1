import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  tone?: "primary" | "intelligence" | "warning" | "positive" | "neutral";
  href?: string;
}) {
  const toneCls = {
    primary: "bg-primary-soft text-primary",
    intelligence: "bg-intelligence-soft text-intelligence-text",
    warning: "bg-warning-bg text-warning-fg",
    positive: "bg-positive-bg text-positive-fg",
    neutral: "bg-neutral-bg text-neutral-fg",
  }[tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
        <span className={cn("flex size-8 items-center justify-center rounded-lg", toneCls)}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-navy tabular-nums dark:text-foreground">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </>
  );
  const cls =
    "block rounded-3xl border border-card-border bg-surface shadow-card p-4 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring";
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function FunnelBars({ data }: { data: { label: string; count: number; href?: string }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <ol className="space-y-2.5">
      {data.map((d, i) => {
        const conv = i > 0 && data[i - 1].count ? Math.round((d.count / data[i - 1].count) * 100) : null;
        return (
          <li key={d.label} className="grid grid-cols-[120px_1fr_auto] items-center gap-3 text-sm">
            <span className="truncate text-muted-foreground">{d.label}</span>
            <span className="relative h-6 overflow-hidden rounded-md bg-neutral-bg">
              <span className="absolute inset-y-0 left-0 rounded-md bg-primary/85" style={{ width: `${Math.max(2, (d.count / max) * 100)}%` }} />
            </span>
            <span className="w-24 text-right tabular-nums">
              <span className="font-semibold">{d.count.toLocaleString("en")}</span>
              {conv !== null ? <span className="ml-1.5 text-xs text-muted-foreground">{conv}%</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function StackedOutcomeBar({ counts }: { counts: { meets: number; insufficient: number; needsReview: number; doesNotMeet: number } }) {
  const total = counts.meets + counts.insufficient + counts.needsReview + counts.doesNotMeet || 1;
  const parts = [
    { k: "Meets essentials", v: counts.meets, cls: "bg-positive-fg" },
    { k: "Missing information", v: counts.insufficient, cls: "bg-warning-fg" },
    { k: "Needs review", v: counts.needsReview, cls: "bg-primary" },
    { k: "Essential not met", v: counts.doesNotMeet, cls: "bg-danger-fg/70" },
  ];
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-neutral-bg" role="img" aria-label={parts.map((p) => `${p.k}: ${p.v}`).join(", ")}>
        {parts.map((p) => (p.v ? <span key={p.k} className={p.cls} style={{ width: `${(p.v / total) * 100}%` }} /> : null))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
        {parts.map((p) => (
          <li key={p.k} className="flex items-center gap-2">
            <span className={cn("size-2.5 rounded-sm", p.cls)} aria-hidden />
            <span className="text-muted-foreground">{p.k}</span>
            <span className="ml-auto font-medium tabular-nums">{p.v.toLocaleString("en")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
