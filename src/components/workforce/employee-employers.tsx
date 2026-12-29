import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, initials } from "@/lib/utils";

export type EmployeeEmployerChoice = {
  id: string;
  href: string;
  selected: boolean;
  orgName: string;
  place?: string;
  roleTitle: string;
  status: string;
  statusLabel: string;
  startLabel: string;
};

function statusTone(status: string): "positive" | "warning" | "neutral" {
  if (status === "active") return "positive";
  if (status === "onboarding" || status === "pending") return "warning";
  return "neutral";
}

export function EmployeeEmployers({ items, needsChoice }: { items: EmployeeEmployerChoice[]; needsChoice: boolean }) {
  return (
    <section className="mb-6" aria-labelledby="your-employers">
      <div className="mb-3">
        <h2 id="your-employers" className="text-lg font-semibold text-navy">
          Your employers
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Each workplace keeps its own schedule, time, and pay. Choose one to open it.</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              aria-current={item.selected ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-2xl border bg-surface p-4 no-underline shadow-card transition-colors hover:border-border-strong",
                item.selected ? "border-primary ring-2 ring-primary/20" : "border-card-border",
              )}
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-sm font-semibold text-primary" aria-hidden>
                {initials(item.orgName)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-navy">{item.orgName}</span>
                <span className="mt-0.5 block truncate text-sm text-foreground">
                  {item.roleTitle}
                  {item.place ? ` · ${item.place}` : ""}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(item.status)}>{item.statusLabel}</Badge>
                  <span className="text-xs text-muted-foreground">{item.startLabel}</span>
                  {item.selected ? <Badge tone="primary">Viewing</Badge> : null}
                </span>
              </span>
              <ArrowRight className={cn("size-4 shrink-0", item.selected ? "text-primary" : "text-muted-foreground")} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {needsChoice ? <p className="mt-3 text-sm text-muted-foreground">Choose which employment to view. Shifts, time, and pay stay separate for each employer.</p> : null}
    </section>
  );
}
