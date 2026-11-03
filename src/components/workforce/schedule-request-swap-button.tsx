"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { requestShiftSwap, respondShiftSwap, withdrawShiftSwap } from "@/server/actions/schedule-ops";

export type SwapEligibleOption = {
  employeeId: string;
  name: string;
  status: string;
};

export function ScheduleRequestSwapButton({
  assignmentId,
  eligible,
}: {
  assignmentId: string;
  eligible: SwapEligibleOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [toEmployeeId, setToEmployeeId] = useState("");
  const [note, setNote] = useState("");

  const options = useMemo(
    () => eligible.filter((o) => o.status === "eligible_full" || o.status === "eligible_partial"),
    [eligible],
  );

  function submit() {
    start(async () => {
      const res = await requestShiftSwap({
        assignmentId,
        toEmployeeId: toEmployeeId || undefined,
        note,
      });
      if (res.ok) {
        toast.success(toEmployeeId ? "Swap requested — cover person notified" : "Open cover requested — manager notified");
        setOpen(false);
        setNote("");
        setToEmployeeId("");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Request swap / cover
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Request swap or cover" description="Managers approve on Schedule. Chat only deep-links — it never approves.">
          <div className="space-y-3">
            <Field label="Cover person (optional)" htmlFor="swap-to">
              <Select id="swap-to" value={toEmployeeId} onChange={(e) => setToEmployeeId(e.target.value)}>
                <option value="">Open cover (manager decides)</option>
                {options.map((o) => (
                  <option key={o.employeeId} value={o.employeeId}>
                    {o.name} · {o.status.replaceAll("_", " ")}
                  </option>
                ))}
              </Select>
            </Field>
            {eligible.length > 0 && options.length === 0 ? (
              <p className="text-xs text-muted-foreground">No currently eligible teammates for a targeted swap — you can still request open cover.</p>
            ) : null}
            <Field label="Note" htmlFor="swap-note">
              <Textarea id="swap-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Optional reason" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={pending} onClick={submit}>
                Submit request
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ScheduleSwapRespondButtons({ swapId }: { swapId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <span className="flex flex-wrap gap-1.5">
      <Button
        type="button"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await respondShiftSwap(swapId, "accept");
            if (res.ok) {
              toast.success("Accepted — manager still needs to approve");
              router.refresh();
            } else toast.error(res.error);
          })
        }
      >
        Accept cover
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await respondShiftSwap(swapId, "decline");
            if (res.ok) {
              toast.success("Declined");
              router.refresh();
            } else toast.error(res.error);
          })
        }
      >
        Decline
      </Button>
    </span>
  );
}

export function ScheduleSwapWithdrawButton({ swapId }: { swapId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await withdrawShiftSwap(swapId);
          if (res.ok) {
            toast.success("Swap withdrawn");
            router.refresh();
          } else toast.error(res.error);
        })
      }
    >
      Withdraw swap
    </Button>
  );
}
