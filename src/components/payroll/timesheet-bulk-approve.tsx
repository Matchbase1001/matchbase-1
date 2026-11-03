"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { decideTimesheet } from "@/server/actions/workforce";

/** Approve eligible clean submitted timesheets one-by-one via existing decideTimesheet. */
export function TimesheetBulkApprove({
  timesheetIds,
  canApprove,
}: {
  timesheetIds: string[];
  canApprove: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState(true);

  if (!canApprove || timesheetIds.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] px-3 py-2 dark:border-border dark:bg-surface-subtle">
      <label className="inline-flex items-center gap-2 text-[13px] text-[#42526e] dark:text-muted-foreground">
        <input
          type="checkbox"
          className="size-4 rounded border-[#dfe1e6]"
          checked={selected}
          onChange={(e) => setSelected(e.target.checked)}
        />
        {timesheetIds.length} clean submitted {timesheetIds.length === 1 ? "timesheet" : "timesheets"} ready to approve
      </label>
      <Button
        size="sm"
        disabled={pending || !selected}
        onClick={() =>
          start(async () => {
            let ok = 0;
            let failed = 0;
            for (const id of timesheetIds) {
              const res = await decideTimesheet(id, true);
              if (res.ok) ok += 1;
              else failed += 1;
            }
            if (ok) toast.success(`Approved ${ok} timesheet${ok === 1 ? "" : "s"}`);
            if (failed) toast.error(`${failed} could not be approved — review individually`);
            router.refresh();
          })
        }
      >
        {pending ? "Approving…" : `Approve ${timesheetIds.length}`}
      </Button>
    </div>
  );
}
