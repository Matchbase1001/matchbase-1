"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { getDevicePosition } from "@/lib/workforce/device-location";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Field } from "@/components/ui/form-controls";
import type { AttendanceEventKind, AttendanceSessionState } from "@/lib/domain/workforce";
import { deriveAttendanceState, validateAttendanceOp } from "@/lib/workforce/attendance";
import { shiftClockGate } from "@/lib/workforce/shift-clock-window";
import { clearAttendanceQueueForUser, loadAttendanceQueue, queueAttendanceOp, syncAttendanceQueue } from "@/components/workforce/attendance-offline";
import { requestAttendanceCorrection } from "@/server/actions/attendance";
import { pendingCount, hasAuthBlockedOps } from "@/lib/workforce/attendance-offline-queue";

const STATE_LABEL: Record<AttendanceSessionState, string> = {
  not_started: "Not clocked in",
  clocked_in: "Clocked in",
  on_break: "On break",
  clocked_out: "Clocked out",
};

const ACTION_FOR_STATE: Partial<Record<AttendanceSessionState, { kind: AttendanceEventKind; label: string }[]>> = {
  not_started: [{ kind: "clock_in", label: "Clock in" }],
  clocked_out: [{ kind: "clock_in", label: "Clock in" }],
  clocked_in: [
    { kind: "break_start", label: "Start break" },
    { kind: "clock_out", label: "Clock out" },
  ],
  on_break: [{ kind: "break_end", label: "End break" }],
};

export type AttendanceClockPanelProps = {
  userId: string;
  employmentId: string;
  /** Server-known events for this employment (evidence already saved). */
  serverEvents: { kind: AttendanceEventKind; deviceAt: string }[];
  requiresClocking: boolean;
  timezone: string;
  assignmentId?: string;
  workplaceId?: string;
  /** Next rostered shift. Absent when nothing is scheduled. */
  shiftStartsAt?: string;
  shiftEndsAt?: string;
  timeViewHref: string;
  correctionsHref: string;
  /**
   * Where this person may clock (workplace clock-in area). When set, clocking
   * is allowed without a rostered shift: the location check is the control.
   */
  clockInArea?: { label: string; radiusM: number };
};

export function AttendanceClockPanel({
  userId,
  employmentId,
  serverEvents,
  requiresClocking,
  timezone,
  assignmentId,
  workplaceId,
  shiftStartsAt,
  shiftEndsAt,
  timeViewHref,
  correctionsHref,
  clockInArea,
}: AttendanceClockPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [badge, setBadge] = useState(0);
  const [authMsg, setAuthMsg] = useState(false);
  const [localHints, setLocalHints] = useState<{ kind: AttendanceEventKind; deviceAt: string }[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [showCorrection, setShowCorrection] = useState(false);
  const [reason, setReason] = useState("");
  const [proposedStart, setProposedStart] = useState("");
  const [proposedEnd, setProposedEnd] = useState("");

  const refreshLocal = useCallback(() => {
    const q = loadAttendanceQueue(userId, employmentId);
    setBadge(pendingCount(q));
    setAuthMsg(hasAuthBlockedOps(q));
    setLocalHints(q.ops.filter((o) => o.status === "pending" || o.status === "syncing" || o.status === "failed").map((o) => ({ kind: o.kind, deviceAt: o.deviceAt })));
  }, [userId, employmentId]);

  const runSync = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const progress = await syncAttendanceQueue(userId, employmentId);
    refreshLocal();
    if (progress.authBlocked) {
      setAuthMsg(true);
      return;
    }
    if (progress.synced > 0) {
      toast.success(progress.synced === 1 ? "Attendance synced" : `${progress.synced} attendance punches synced`);
      router.refresh();
    }
    if (progress.failed > 0 && !progress.authBlocked) {
      const q = loadAttendanceQueue(userId, employmentId);
      const err = q.ops.find((o) => o.status === "failed" || o.status === "conflict")?.lastError;
      if (err) toast.error(err);
    }
  }, [userId, employmentId, refreshLocal, router]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    refreshLocal();
    void runSync();
    const onOnline = () => void runSync();
    const onVis = () => {
      if (document.visibilityState === "visible") void runSync();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [refreshLocal, runSync]);

  // Server evidence + unsynced local ops. Pending never claimed as server-saved.
  const derived = deriveAttendanceState([...serverEvents, ...localHints]);
  const inSession = derived === "clocked_in" || derived === "on_break";
  const rosterGate = shiftClockGate(now, shiftStartsAt && shiftEndsAt ? { startsAt: shiftStartsAt, endsAt: shiftEndsAt } : null, inSession);
  // Unrostered staff at a venue with a clock-in area clock in on arrival; someone mid-shift can always clock out.
  const gate = rosterGate === "no_shift" && (clockInArea || inSession) ? "open" : rosterGate;
  const locked = gate !== "open";
  const gateMessage = gate === "no_shift" ? "You do not have any upcoming shifts scheduled" : gate === "too_far" ? "your shift is too far away" : null;
  const lockedButton = locked ? "disabled:border-border disabled:bg-neutral-bg disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none" : undefined;

  const punch = (kind: AttendanceEventKind, breakPaid?: boolean) => {
    if (locked) return;
    const valid = validateAttendanceOp(derived, kind);
    if (!valid.ok) {
      toast.error(valid.error);
      return;
    }
    start(async () => {
      // Clock in/out is only accepted at the venue, so read the phone's position first.
      const needsFix = kind === "clock_in" || kind === "clock_out";
      if (needsFix) toast.message("Checking your location…");
      const where = needsFix ? await getDevicePosition() : {};
      const saved = queueAttendanceOp({
        userId,
        employmentId,
        kind,
        assignmentId,
        workplaceId,
        breakPaid: kind === "break_start" ? breakPaid === true : undefined,
        location: where.location,
        locationError: where.locationError,
      });
      if (!saved.persisted) {
        toast.error("This punch was not saved on this device. Check storage and try again.");
        return;
      }
      refreshLocal();
      toast.message(
        kind === "clock_in" ? "Clock in queued" : kind === "clock_out" ? "Clock out queued" : kind === "break_start" ? (breakPaid ? "Paid rest queued" : "Unpaid meal queued") : "Break end queued",
        { description: navigator.onLine ? "Syncing…" : "Will sync when you are back online. Not server-saved yet." },
      );
      await runSync();
    });
  };

  const submitCorrection = () => {
    if (locked) return;
    start(async () => {
      const res = await requestAttendanceCorrection({
        employmentId,
        reason,
        proposedStartsAt: proposedStart ? new Date(proposedStart).toISOString() : undefined,
        proposedEndsAt: proposedEnd ? new Date(proposedEnd).toISOString() : undefined,
      });
      if (res.ok) {
        toast.success("Correction requested — original punches are unchanged");
        setShowCorrection(false);
        setReason("");
        router.refresh();
      } else toast.error(res.error);
    });
  };

  if (!requiresClocking) {
    return (
      <div className="space-y-2 text-sm">
        <p className="text-muted-foreground">Clocking is optional for this role (salaried / office policy). Planned shifts still appear on Schedule; pay uses approved timesheets.</p>
        <p className="text-xs text-muted-foreground">Timezone: {timezone.replace(/_/g, " ")}</p>
        {gateMessage ? <p className="text-sm text-muted-foreground">{gateMessage}</p> : null}
        {clockInArea ? (
          <p className="text-[13px] text-muted-foreground">
            Clock in and out within {clockInArea.radiusM} m of {clockInArea.label}. Your phone&apos;s location is checked at that moment only.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {derived === "clocked_in" ? (
            <>
              <Button size="sm" variant="secondary" className={lockedButton} disabled={pending || locked} onClick={() => punch("break_start", true)}>
                Start paid rest
              </Button>
              <Button size="sm" variant="secondary" className={lockedButton} disabled={pending || locked} onClick={() => punch("break_start", false)}>
                Start unpaid meal
              </Button>
              <Button size="sm" variant="secondary" className={lockedButton} disabled={pending || locked} onClick={() => punch("clock_out")}>
                Clock out
              </Button>
            </>
          ) : (
            (ACTION_FOR_STATE[derived] ?? []).map((a) => (
              <Button key={a.kind} size="sm" variant="secondary" className={lockedButton} disabled={pending || locked} onClick={() => punch(a.kind)}>
                {a.label}
              </Button>
            ))
          )}
          {locked ? (
            <Button size="sm" variant="ghost" className={lockedButton} disabled>
              Time history
            </Button>
          ) : (
            <Button size="sm" variant="ghost" asChild>
              <Link href={timeViewHref}>Time history</Link>
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="outline">{STATE_LABEL[derived]}</Badge>
        {badge > 0 ? (
          <Badge tone="outline">
            {badge} pending sync{badge === 1 ? "" : "s"}
          </Badge>
        ) : null}
        {authMsg ? <span className="text-destructive text-xs">Sign in to sync</span> : null}
      </div>
      <p className="text-xs text-muted-foreground">Workplace time · {timezone.replace(/_/g, " ")}. Queued punches are not server-saved until sync succeeds.</p>
      {gateMessage ? <p className="text-sm text-foreground">{gateMessage}</p> : null}
      {clockInArea ? (
        <p className="text-[13px] text-muted-foreground">
          Clock in and out within {clockInArea.radiusM} m of {clockInArea.label}. Your phone&apos;s location is checked at that moment only.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {derived === "clocked_in" ? (
          <>
            <Button size="sm" className={lockedButton} disabled={pending || locked} onClick={() => punch("break_start", true)}>
              Start paid rest
            </Button>
            <Button size="sm" variant="secondary" className={lockedButton} disabled={pending || locked} onClick={() => punch("break_start", false)}>
              Start unpaid meal
            </Button>
            <Button size="sm" variant="secondary" className={lockedButton} disabled={pending || locked} onClick={() => punch("clock_out")}>
              Clock out
            </Button>
          </>
        ) : (
          (ACTION_FOR_STATE[derived] ?? []).map((a) => (
            <Button key={a.kind} size="sm" className={lockedButton} disabled={pending || locked} onClick={() => punch(a.kind)}>
              {pending ? "Working…" : a.label}
            </Button>
          ))
        )}
        {locked ? (
          <Button size="sm" variant="secondary" className={lockedButton} disabled>
            Planned vs actual
          </Button>
        ) : (
          <Button size="sm" variant="secondary" asChild>
            <Link href={timeViewHref}>Planned vs actual</Link>
          </Button>
        )}
        <Button size="sm" variant="ghost" className={lockedButton} disabled={locked} onClick={() => setShowCorrection((v) => !v)}>
          Request correction
        </Button>
      </div>
      {!locked && showCorrection ? (
        <div className="space-y-2 rounded-lg border border-border bg-surface-subtle p-3">
          <p className="text-xs text-muted-foreground">Corrections are separate records — original punches stay as evidence.</p>
          <Field label="Reason" htmlFor="att-corr-reason">
            <Input id="att-corr-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Forgot to clock out…" />
          </Field>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Proposed start (optional)" htmlFor="att-corr-start">
              <Input id="att-corr-start" type="datetime-local" value={proposedStart} onChange={(e) => setProposedStart(e.target.value)} />
            </Field>
            <Field label="Proposed end (optional)" htmlFor="att-corr-end">
              <Input id="att-corr-end" type="datetime-local" value={proposedEnd} onChange={(e) => setProposedEnd(e.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || reason.trim().length < 3} onClick={submitCorrection}>
              Submit correction
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link href={correctionsHref}>View corrections</Link>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Call before logout so shared devices do not leave another user’s queue. */
export function clearAttendanceQueuesOnLogout(userId: string | undefined) {
  if (userId) clearAttendanceQueueForUser(userId);
}
