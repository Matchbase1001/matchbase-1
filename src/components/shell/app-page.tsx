import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Soft radial wash behind page content — matches Payroll overview atmosphere. */
export function PageAtmosphere({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 -top-6 h-72 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--primary)_18%,transparent),transparent_55%),radial-gradient(ellipse_at_top_right,color-mix(in_oklab,var(--navy)_12%,transparent),transparent_50%)]",
        className,
      )}
    />
  );
}

/** Relative wrapper so atmosphere sits behind page content. */
export function AppPage({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative", className)}>
      <PageAtmosphere />
      <div className="relative">{children}</div>
    </div>
  );
}

/** Dark navy band for status / liability / next-action heroes. */
export function SidebarHero({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "hero-on-dark relative mb-8 overflow-hidden rounded-3xl bg-hero text-white [--color-sidebar-muted:#bfd3f7] [--color-sidebar-border:rgb(255_255_255/0.16)] [--color-sidebar-accent:rgb(255_255_255/0.12)]",
        className,
      )}
    >
      {/* The logo's blue and mint circles, kept to the top-right corner. */}
      <div aria-hidden className="pointer-events-none absolute -top-28 -right-24 size-72 rounded-full bg-[#0a6bf0] opacity-45" />
      <div aria-hidden className="pointer-events-none absolute top-16 -right-6 size-24 rounded-full bg-mint opacity-25" />
      <div className="relative">{children}</div>
    </section>
  );
}

/** Compact exception callout — use instead of SidebarHero on Workplace hubs. */
export function ExceptionStrip({
  children,
  href,
  linkLabel,
  className,
}: {
  children: React.ReactNode;
  href?: string;
  linkLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-fg/30 bg-warning-bg/50 px-4 py-2.5 text-sm",
        className,
      )}
    >
      <div className="min-w-0 text-foreground">{children}</div>
      {href && linkLabel ? (
        <Link href={href} className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline">
          {linkLabel}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

export function MetricTile({
  href,
  label,
  value,
  sub,
  alert,
  className,
  icon: Icon,
  iconClassName,
}: {
  href?: string;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  alert?: boolean;
  className?: string;
  icon?: LucideIcon;
  iconClassName?: string;
}) {
  const body = Icon ? (
    <div className="flex items-start gap-3">
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary", iconClassName)}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-3xl font-semibold tracking-tight text-navy tabular-nums">{value}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{label}</span>
        {sub ? <span className="mt-1 block text-xs text-muted-foreground">{sub}</span> : null}
      </span>
    </div>
  ) : (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        {href ? (
          <ArrowRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
        ) : null}
      </div>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-navy tabular-nums">{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </>
  );
  const cls = cn(
    "rounded-3xl border border-card-border bg-surface shadow-card px-4 py-4 backdrop-blur-sm transition-all",
    href && "group hover:-translate-y-0.5 hover:shadow-card-hover",
    alert && "border-warning-fg/35",
    className,
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function MetricTileGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn("relative mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4", className)}>{children}</section>;
}

/** Content panel matching Payroll overview sections. */
export function SurfaceSection({
  children,
  className,
  title,
  description,
  action,
  id,
  icon: Icon,
  iconClassName,
}: {
  children: React.ReactNode;
  className?: string;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  id?: string;
  icon?: LucideIcon;
  iconClassName?: string;
}) {
  return (
    <section id={id} className={cn("rounded-3xl border border-card-border bg-surface shadow-card p-5 sm:p-6", className)}>
      {title || description || action ? (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {title ? (
              <h2 className="flex items-center gap-2 text-lg font-semibold text-navy">
                {Icon ? (
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary", iconClassName)}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                ) : null}
                {title}
              </h2>
            ) : null}
            {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function WorkspaceLink({
  href,
  label,
  detail,
  icon: Icon,
  disabled = false,
}: {
  href: string;
  label: string;
  detail: string;
  icon: LucideIcon;
  disabled?: boolean;
}) {
  const body = (
    <>
      <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", disabled ? "bg-muted text-muted-foreground" : "bg-primary-soft text-primary")}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className={cn("flex items-center gap-1.5 text-sm font-medium", disabled ? "text-muted-foreground" : "text-foreground")}>
          {label}
          {disabled ? <span className="text-[10px] font-medium">Coming soon</span> : null}
        </span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
    </>
  );
  if (disabled) {
    return (
      <span aria-disabled="true" title={`${label} is coming soon`} className="flex cursor-not-allowed items-start gap-3 rounded-xl px-3 py-2.5 text-muted-foreground/70">
        {body}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="flex items-start gap-3 rounded-xl border border-transparent px-3 py-2.5 transition-colors hover:border-border hover:bg-surface-subtle"
    >
      {body}
    </Link>
  );
}

export function PulseStep({
  index,
  label,
  hint,
  done,
}: {
  index: number;
  label: string;
  hint: string;
  done?: boolean;
}) {
  return (
    <li
      className={cn(
        "rounded-xl border border-white/12 bg-white/5 px-3 py-3 backdrop-blur-sm transition-colors",
        done && "border-white/25 bg-white/10",
      )}
    >
      <p className="text-[11px] font-medium tracking-wide text-sidebar-muted uppercase">
        {String(index).padStart(2, "0")}
      </p>
      <p className="mt-1 text-sm font-semibold">{label}</p>
      <p className="mt-0.5 text-xs text-sidebar-muted">{hint}</p>
    </li>
  );
}
