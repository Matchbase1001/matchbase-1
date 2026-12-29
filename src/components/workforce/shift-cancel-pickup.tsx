"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { hoursLabel } from "@/lib/workforce/break-totals";
import { cancelMyShift, pickUpShift, type PickupShiftItem } from "@/server/actions/workforce";

/** Staff: "Can't work this shift" until 24 hours before it starts. */
export function CancelMyShiftButton({ assignmentId, label }: { assignmentId: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        Can&apos;t work this shift
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Cancel this shift?" description={`${label}. Your manager is told, and the shift opens for your team to pick up.`}>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Reason (optional)</span>
            <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Sick, exam" />
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
              Keep shift
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await cancelMyShift({ assignmentId, reason });
                  if (res.ok) {
                    toast.success(res.data?.notified ? `Shift cancelled. ${res.data.notified} teammates were told it's free.` : "Shift cancelled. Your manager was told.");
                    setOpen(false);
                    router.refresh();
                  } else toast.error(res.error);
                })
              }
            >
              {pending ? "Cancelling…" : "Cancel shift"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function when(item: PickupShiftItem) {
  const tz = item.timezone;
  const day = new Date(item.startsAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
  const t = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz });
  return `${day} · ${t(item.startsAt)} – ${t(item.endsAt)}`;
}

/** Staff: open shifts you can pick up. */
export function PickupShiftsList({ items, approvalHours }: { items: PickupShiftItem[]; approvalHours: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="pickup-empty">
        No shifts to pick up right now. When someone can&apos;t work a shift you&apos;re free for, you&apos;ll get a notification.
      </p>
    );
  }
  return (
    <ul className="space-y-2" data-testid="pickup-list">
      {items.map((item) => (
        <li key={item.shiftId} className="flex flex-col gap-3 rounded-2xl border border-card-border bg-surface p-4 sm:flex-row sm:items-center">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <CalendarPlus className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-navy tabular-nums">{when(item)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {item.roleTitle} · {item.workplaceLabel} · {hoursLabel(item.paidMinutes)} paid · {hoursLabel(item.weekPaidMinutesAfter)} this week if you take it
            </p>
          </div>
          {item.needsApproval ? <Badge tone="warning">Over {item.approvalHours ?? approvalHours}h: manager approval</Badge> : null}
          <Button
            size="sm"
            disabled={pending}
            onClick={() => {
              setBusy(item.shiftId);
              start(async () => {
                const res = await pickUpShift({ shiftId: item.shiftId, employmentId: item.employmentId });
                if (res.ok) {
                  toast.success(res.data?.needsApproval ? `Requested. Your manager needs to approve it because it takes you over ${item.approvalHours}h this week.` : "Shift picked up. It's on your schedule.");
                  router.refresh();
                } else {
                  toast.error(res.error);
                  router.refresh();
                }
                setBusy(null);
              });
            }}
          >
            {busy === item.shiftId ? "Picking up…" : item.needsApproval ? "Ask to pick up" : "Pick up"}
          </Button>
        </li>
      ))}
    </ul>
  );
}
