"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { requestWorkplaceAvailability } from "@/server/actions/workplace-availability";
import { Button } from "@/components/ui/button";

export function RequestAvailabilityButton({
  employeeId,
  pendingRequest,
  hasSchedule = false,
}: {
  employeeId: string;
  pendingRequest: boolean;
  hasSchedule?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (pendingRequest) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden />
        Waiting on this employee. A request is already open for this workplace.
      </p>
    );
  }
  return (
    <Button
      type="button"
      variant={hasSchedule ? "secondary" : "primary"}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await requestWorkplaceAvailability(employeeId);
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          toast.success(res.data?.status === "pending" ? "A request is already waiting." : "Availability request sent.");
          router.refresh();
        })
      }
    >
      {pending ? "Sending…" : hasSchedule ? "Request an update" : "Request availability"}
    </Button>
  );
}
