"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { decideShiftSwap, expireShiftSwap } from "@/server/actions/schedule-ops";

export type ScheduleSwapListItem = {
  id: string;
  status: string;
  fromName: string;
  toName?: string;
  roleTitle: string;
  workplaceLabel: string;
  startsAt: string;
  assignmentId: string;
  shiftId: string;
  note?: string;
};

export function ScheduleSwapPanel({
  swaps,
  highlightId,
}: {
  swaps: ScheduleSwapListItem[];
  highlightId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  function decide(id: string, decision: "approve" | "reject") {
    setBusyId(id);
    start(async () => {
      const res = await decideShiftSwap(id, decision);
      if (res.ok) {
        toast.success(decision === "approve" ? "Swap approved (assignments updated atomically)" : "Swap rejected");
        router.refresh();
      } else toast.error(res.error);
      setBusyId(null);
    });
  }

  function expire(id: string) {
    setBusyId(id);
    start(async () => {
      const res = await expireShiftSwap(id);
      if (res.ok) {
        toast.success("Swap marked expired");
        router.refresh();
      } else toast.error(res.error);
      setBusyId(null);
    });
  }

  if (!swaps.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No open swap/cover requests. Employees request from My Job; chat only deep-links here — it never approves.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Approve atomically withdraws/reassigns with version checks. Chat notifications deep-link here and never approve.
      </p>
      <ul className="space-y-2">
        {swaps.map((s) => {
          const open = s.status === "requested" || s.status === "accepted";
          const highlighted = highlightId === s.id;
          return (
            <li
              key={s.id}
              id={`swap-${s.id}`}
              className={`rounded-lg border px-3 py-2 text-sm ${highlighted ? "border-primary bg-primary-soft" : "border-border"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={open ? "warning" : "neutral"}>{s.status}</Badge>
                <span className="font-medium">{s.roleTitle}</span>
                <span className="text-muted-foreground">{s.workplaceLabel}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {s.fromName}
                {s.toName ? ` → ${s.toName}` : " → open cover"}
                {" · "}
                {s.startsAt.slice(0, 16).replace("T", " ")}
                {s.note ? ` · “${s.note}”` : ""}
              </p>
              {open ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(s.status === "accepted" || !s.toName) && (
                    <Button type="button" size="sm" disabled={pending && busyId === s.id} onClick={() => decide(s.id, "approve")}>
                      Approve
                    </Button>
                  )}
                  {s.toName && s.status === "requested" ? (
                    <span className="text-xs text-muted-foreground self-center">Waiting for {s.toName} to accept</span>
                  ) : null}
                  <Button type="button" size="sm" variant="ghost" disabled={pending && busyId === s.id} onClick={() => decide(s.id, "reject")}>
                    Reject
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={pending && busyId === s.id} onClick={() => expire(s.id)}>
                    Expire
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
