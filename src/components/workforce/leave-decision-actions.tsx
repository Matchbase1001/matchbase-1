"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { Sheet, SheetContent } from "@/components/ui/overlay";
import { WhatChangesPanel } from "@/components/workforce/what-changes-panel";
import type { WhatChangesPreview } from "@/lib/workforce/what-changes";
import {
  amendLeave,
  decideLeave,
  previewLeaveDecision,
  withdrawLeave,
} from "@/server/actions/workforce";

/** Manager approve/decline with What changes? preview + fingerprint recheck. */
export function LeaveEmployerActions({ leaveId }: { leaveId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [approve, setApprove] = useState(true);
  const [whatChanges, setWhatChanges] = useState<WhatChangesPreview | null>(null);
  const [diverged, setDiverged] = useState<string[] | undefined>(undefined);

  function openDecide(nextApprove: boolean) {
    setApprove(nextApprove);
    setOpen(true);
    setWhatChanges(null);
    setDiverged(undefined);
    start(async () => {
      const res = await previewLeaveDecision(leaveId, nextApprove);
      if (!res.ok) {
        toast.error(res.error);
        setOpen(false);
        return;
      }
      setWhatChanges(res.data!.whatChanges);
      setDiverged(undefined);
    });
  }

  function confirm() {
    if (!whatChanges) {
      toast.error("Preview What changes? first.");
      return;
    }
    start(async () => {
      const check = await previewLeaveDecision(leaveId, approve, whatChanges.plannedFingerprint);
      if (!check.ok) {
        toast.error(check.error);
        return;
      }
      setWhatChanges(check.data!.whatChanges);
      if (check.data!.whatChangesStillValid === false) {
        setDiverged(check.data!.whatChangesDiverged);
        toast.error("What changes? drifted — review the updated preview, then confirm again.");
        return;
      }
      const res = await decideLeave(leaveId, approve, check.data!.whatChanges.plannedFingerprint);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(approve ? "Leave recorded — coverage and gaps recomputed" : "Leave declined");
      setOpen(false);
      setWhatChanges(null);
      setDiverged(undefined);
      router.refresh();
    });
  }

  return (
    <>
      <span className="flex gap-1.5">
        <Button type="button" size="sm" disabled={pending} onClick={() => openDecide(true)}>
          Approve
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => openDecide(false)}>
          Decline
        </Button>
      </span>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          title={approve ? "Approve leave" : "Decline leave"}
          description="Review What changes? before confirming. Coverage impact is recomputed only on approve."
          side="right"
          className="sm:max-w-md"
        >
          <div className="space-y-3 text-sm">
            {whatChanges ? <WhatChangesPanel preview={whatChanges} diverged={diverged} /> : (
              <p className="text-xs text-muted-foreground">{pending ? "Building preview…" : "No preview yet."}</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => openDecide(approve)}>
                Refresh preview
              </Button>
              <Button
                type="button"
                size="sm"
                variant={approve ? "primary" : "danger"}
                disabled={pending || !whatChanges}
                onClick={confirm}
              >
                {pending ? "Working…" : approve ? "Confirm approve" : "Confirm decline"}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** Employee amend / withdraw while leave is still pending (matches request-tracker flags). */
export function LeaveEmployeeActions({
  leaveId,
  startsAt,
  endsAt,
  note,
}: {
  leaveId: string;
  startsAt: string;
  endsAt: string;
  note?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [amendOpen, setAmendOpen] = useState(false);
  const toLocal = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const [from, setFrom] = useState(() => toLocal(startsAt));
  const [to, setTo] = useState(() => toLocal(endsAt));
  const [noteDraft, setNoteDraft] = useState(note ?? "");

  return (
    <span className="flex flex-wrap gap-1.5">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => {
          setFrom(toLocal(startsAt));
          setTo(toLocal(endsAt));
          setNoteDraft(note ?? "");
          setAmendOpen(true);
        }}
      >
        Amend
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await withdrawLeave(leaveId);
            if (res.ok) {
              toast.success("Leave withdrawn");
              router.refresh();
            } else toast.error(res.error);
          })
        }
      >
        Withdraw
      </Button>
      <Sheet open={amendOpen} onOpenChange={setAmendOpen}>
        <SheetContent title="Amend leave" description="Update dates or note while the request is still pending." side="right" className="sm:max-w-md">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await amendLeave({
                  leaveId,
                  startsAt: new Date(from).toISOString(),
                  endsAt: new Date(to).toISOString(),
                  note: noteDraft || undefined,
                });
                if (res.ok) {
                  toast.success("Leave amended");
                  setAmendOpen(false);
                  router.refresh();
                } else toast.error(res.error);
              });
            }}
          >
            <Field label="From" htmlFor={`amend-from-${leaveId}`} required>
              <Input id={`amend-from-${leaveId}`} type="datetime-local" required value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" htmlFor={`amend-to-${leaveId}`} required>
              <Input id={`amend-to-${leaveId}`} type="datetime-local" required value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Note (optional)" htmlFor={`amend-note-${leaveId}`}>
              <Input id={`amend-note-${leaveId}`} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} />
            </Field>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Saving…" : "Save amendment"}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </span>
  );
}
