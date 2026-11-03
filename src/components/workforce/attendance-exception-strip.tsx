"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { AttendanceException } from "@/lib/workforce/attendance";
import { reviewAttendanceCorrection } from "@/server/actions/attendance";

const KIND_LABEL: Record<AttendanceException["kind"], string> = {
  open_clock: "Open clock",
  missing_punch: "Missing punch",
  pending_correction: "Correction",
};

export function AttendanceExceptionStrip({
  exceptions,
}: {
  exceptions: AttendanceException[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!exceptions.length) return null;

  const review = (id: string, decision: "approve" | "reject") => {
    start(async () => {
      const res = await reviewAttendanceCorrection(id, decision);
      if (res.ok) {
        toast.success(decision === "approve" ? "Correction approved" : "Correction rejected");
        router.refresh();
      } else toast.error(res.error);
    });
  };

  return (
    <div className="mb-4 overflow-hidden rounded-lg border border-[#dfe1e6] bg-[#fff] dark:border-border dark:bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-[#ebecf0] bg-[#f4f5f7] px-4 py-2 dark:border-border dark:bg-surface-subtle">
        <p className="text-[13px] font-semibold text-[#172b4d] dark:text-foreground">
          Attendance exceptions ({exceptions.length})
        </p>
        <p className="text-[12px] text-[#6b7785]">Planned ≠ worked ≠ approved pay</p>
      </div>
      <ul className="divide-y divide-[#ebecf0] dark:divide-border">
        {exceptions.slice(0, 12).map((ex, i) => (
          <li key={`${ex.kind}-${ex.employeeId}-${ex.correctionId ?? ex.assignmentId ?? i}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                <span className="mr-2 inline-block rounded bg-[#ebecf0] px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#42526e] dark:bg-muted dark:text-muted-foreground">
                  {KIND_LABEL[ex.kind]}
                </span>
                {ex.employeeName}
              </p>
              <p className="mt-0.5 text-[12px] text-[#6b7785]">{ex.detail}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {ex.kind === "pending_correction" && ex.correctionId ? (
                <>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => review(ex.correctionId!, "approve")}>
                    Approve
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => review(ex.correctionId!, "reject")}>
                    Reject
                  </Button>
                </>
              ) : null}
              {ex.href ? (
                <Link href={ex.href} className="text-[12px] font-medium text-[#0052cc] hover:underline dark:text-primary">
                  Open
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
