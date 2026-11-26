import * as React from "react";
import Link from "next/link";
import { cn, initials } from "@/lib/utils";
import { ChevronRight } from "lucide-react";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-skeleton rounded-md bg-neutral-bg", className)} />;
}

export function Avatar({ name, className, tone = "neutral", src }: { name: string; className?: string; tone?: "neutral" | "primary" | "intelligence"; /** Real profile photo when one exists; initials are the fallback. */ src?: string }) {
  if (src) {
    // Decorative: the person's name is always rendered adjacent in our layouts.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" aria-hidden className={cn("size-8 shrink-0 rounded-full object-cover", className)} />;
  }
  const toneCls = { neutral: "bg-neutral-bg text-neutral-fg", primary: "bg-primary-soft text-primary", intelligence: "bg-intelligence-soft text-intelligence-text" }[tone];
  return (
    <span aria-hidden className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold", toneCls, className)}>
      {initials(name)}
    </span>
  );
}

export function EmptyState({ icon, title, description, action, className }: { icon?: React.ReactNode; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border-strong bg-surface/80 px-6 py-14 text-center backdrop-blur-sm", className)}>
      {icon ? <div className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary [&_svg]:size-5">{icon}</div> : null}
      <div>
        <p className="text-base font-semibold text-navy">{title}</p>
        {description ? <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export interface Crumb {
  label: string;
  href?: string;
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
  badge,
  eyebrow,
  belowTitle,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: Crumb[];
  badge?: React.ReactNode;
  /** Optional section label above the title (Payroll-style primary eyebrow). */
  eyebrow?: React.ReactNode;
  /** Sits under the title and badge, above the description. */
  belowTitle?: React.ReactNode;
}) {
  return (
    <header className="relative mb-8 flex flex-col gap-4">
      {breadcrumbs?.length ? (
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1 text-[13px] text-muted-foreground">
            {breadcrumbs.map((c, i) => (
              <li key={i} className="flex items-center gap-1">
                {c.href ? (
                  <Link href={c.href} className="hover:text-foreground hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span aria-current="page" className="text-foreground">
                    {c.label}
                  </span>
                )}
                {i < breadcrumbs.length - 1 ? <ChevronRight aria-hidden className="size-3.5" /> : null}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div className={cn("flex flex-col gap-4 lg:flex-row lg:justify-between", belowTitle ? "lg:items-start" : "lg:items-end")}>
        <div className="min-w-0 max-w-2xl">
          {eyebrow ? <p className="text-sm font-medium tracking-wide text-primary">{eyebrow}</p> : null}
          <div className={cn("flex flex-wrap items-center gap-2", eyebrow && "mt-1")}>
            <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">{title}</h1>
            {badge}
          </div>
          {belowTitle ? <div className="mt-3">{belowTitle}</div> : null}
          {description ? <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export function SectionHeading({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-navy">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{children}</kbd>;
}

/** Shown when the server denies access to a page. The check itself happens on the server. */
export function NoAccess({ title = "You don't have access to this page", description, backHref = "/employer/dashboard" }: { title?: string; description: React.ReactNode; backHref?: string }) {
  return (
    <div className="mx-auto max-w-lg py-16">
      <EmptyState
        title={title}
        description={description}
        action={
          <Link href={backHref} className="text-sm font-medium text-primary hover:underline">
            Go back
          </Link>
        }
      />
    </div>
  );
}

/** Shown when the organisation's server-side plan doesn't include a feature. */
export function UpgradePrompt({ feature, reason, canManageBilling }: { feature: string; reason: string; canManageBilling: boolean }) {
  return (
    <div className="mx-auto max-w-lg py-16">
      <EmptyState
        title={`${feature} isn't included in your plan`}
        description={reason}
        action={
          canManageBilling ? (
            <Link href="/employer/billing" className="text-sm font-medium text-primary hover:underline">
              Compare plans
            </Link>
          ) : (
            <p className="text-xs text-muted-foreground">Ask your organisation owner about upgrading.</p>
          )
        }
      />
    </div>
  );
}

/** Visible label distinguishing simulated or mocked activity from live operations. */
export function DemoNotice({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("inline-flex items-center gap-1.5 rounded-md border border-dashed border-warning-fg/40 bg-warning-bg px-2.5 py-1 text-xs text-warning-fg", className)}>
      <span className="font-semibold">Demo</span>
      <span aria-hidden>·</span>
      {children}
    </p>
  );
}
