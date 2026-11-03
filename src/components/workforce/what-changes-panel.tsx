import type { WhatChangesPreview, WhatChangesCategory } from "@/lib/workforce/what-changes";
import { cn } from "@/lib/utils";

const CATEGORY_LABEL: Record<WhatChangesCategory, string> = {
  people: "People",
  shifts: "Shifts",
  requests: "Requests",
  pay: "Pay",
  access: "Access",
  notifications: "Notifications",
};

export function WhatChangesPanel({
  preview,
  diverged,
  className,
}: {
  preview: WhatChangesPreview | null;
  /** When revalidation failed — show drift lines. */
  diverged?: string[];
  className?: string;
}) {
  if (!preview) return null;

  const byCategory = CATEGORY_ORDERED(preview);

  return (
    <div className={cn("rounded-lg border border-border bg-surface-subtle/60 px-3 py-2.5 text-sm", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-foreground">{preview.title}</p>
        <p className="text-[11px] tabular-nums text-muted-foreground">{preview.plannedFingerprint}</p>
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">{preview.summary}</p>
      {diverged?.length ? (
        <p className="mt-2 rounded-md border border-warning-fg/30 bg-warning-bg/40 px-2 py-1.5 text-xs text-warning-fg">
          Plan changed since preview — re-check before confirming. {diverged.slice(0, 4).join("; ")}
          {diverged.length > 4 ? "…" : ""}
        </p>
      ) : null}
      {!preview.items.length ? (
        <p className="mt-2 text-xs text-muted-foreground">No downstream effects detected.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {byCategory.map(([category, items]) => (
            <li key={category}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {CATEGORY_LABEL[category]}
              </p>
              <ul className="mt-0.5 space-y-0.5">
                {items.map((item, i) => (
                  <li key={`${item.id ?? item.label}-${i}`} className="text-xs text-foreground">
                    <span className="font-medium">{item.label}</span>
                    {item.detail ? <span className="text-muted-foreground"> — {item.detail}</span> : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CATEGORY_ORDERED(preview: WhatChangesPreview) {
  const order: WhatChangesCategory[] = ["people", "shifts", "requests", "pay", "access", "notifications"];
  const map = new Map<WhatChangesCategory, typeof preview.items>();
  for (const item of preview.items) {
    const list = map.get(item.category) ?? [];
    list.push(item);
    map.set(item.category, list);
  }
  return order.filter((c) => map.has(c)).map((c) => [c, map.get(c)!] as const);
}
