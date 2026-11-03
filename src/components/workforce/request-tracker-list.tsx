import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { TrackedRequest } from "@/lib/workforce/request-tracker";
import { cn } from "@/lib/utils";

const CATEGORY_LABEL: Partial<Record<TrackedRequest["kind"], string>> = {
  leave: "Leave",
  absence: "Absence",
  swap: "Swap",
  extra_hours: "Extra hours",
  attendance_correction: "Correction",
  onboarding_review: "Onboarding",
  payroll_enquiry: "Payroll",
  recruitment: "Hiring",
};

export function RequestTrackerList({
  rows,
  highlightId,
  emptyTitle = "No open requests",
  emptyDescription = "Leave, swaps, extra hours, corrections, onboarding reviews, and payroll enquiries appear here from their source records.",
  actionsById,
  compact,
}: {
  rows: TrackedRequest[];
  highlightId?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Domain-specific action slots keyed by request id — never a generic approve. */
  actionsById?: Record<string, ReactNode>;
  compact?: boolean;
}) {
  if (!rows.length) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
        <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
        <p className="mt-1 text-xs text-muted-foreground">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <ul className={cn("divide-y divide-border rounded-lg border border-border bg-surface", compact && "text-[13px]")}>
      {rows.map((row) => {
        const highlighted = highlightId === row.id;
        return (
          <li
            key={`${row.kind}-${row.id}`}
            id={`tracked-${row.id}`}
            className={cn("px-3 py-2.5 sm:px-4", highlighted && "bg-primary-soft/60 ring-1 ring-inset ring-primary")}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="outline">{CATEGORY_LABEL[row.kind] ?? row.kindLabel}</Badge>
                  <Badge tone={row.statusTone}>{row.status}</Badge>
                  <Link href={row.subjectHref} className="font-medium text-foreground hover:text-primary hover:underline">
                    {row.subjectLabel}
                  </Link>
                </div>
                <p className="text-xs text-muted-foreground">
                  Requester {row.requesterLabel}
                  {" · "}
                  Responsible {row.responsibleLabel}
                  {row.deadline ? ` · Due ${row.deadline.slice(0, 10)}` : ""}
                </p>
                <p className="text-xs text-foreground">
                  <span className="text-muted-foreground">Next: </span>
                  {row.nextAction}
                </p>
                {row.decisionReason ? (
                  <p className="text-xs text-muted-foreground">
                    Reason: {row.decisionReason}
                  </p>
                ) : null}
                {row.history.length > 1 ? (
                  <ol className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                    {row.history.slice(-3).map((h, i) => (
                      <li key={`${h.at}-${i}`}>
                        {h.at.slice(0, 10)} · {h.label}
                        {h.by ? ` · ${h.by}` : ""}
                      </li>
                    ))}
                  </ol>
                ) : null}
                {(row.canAmend || row.canWithdraw) && !actionsById?.[row.id] ? (
                  <p className="text-[11px] text-muted-foreground">
                    {row.canAmend ? "Amend allowed on source record. " : ""}
                    {row.canWithdraw ? "Withdraw allowed on source record." : ""}
                  </p>
                ) : null}
              </div>
              {actionsById?.[row.id] ? <div className="shrink-0">{actionsById[row.id]}</div> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
