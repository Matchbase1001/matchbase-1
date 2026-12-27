"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { payableFromWorkedMinutes } from "@/lib/workforce/award-breaks";
import type { WorkplaceIndustry } from "@/lib/workforce/industry-awards";
import type { InstrumentConfirmation } from "@/lib/domain/workforce";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/form-controls";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import {
  acceptPayrollHandoff,
  activateEmployee,
  applyRosterDraft,
  approveCoverPlan,
  approvePayRun,
  assignInternal,
  cancelPayRun,
  confirmAssignment,
  declineAcceptedAssignment,
  convertRequestToJob,
  createRecruitmentRequest,
  createShift,
  createTimesheet,
  decideExtraHours,
  decideRecruitmentRequest,
  decideTimesheet,
  deleteShift,
  getCoverPlan,
  previewRosterDraft,
  requestExtraHours,
  requestLeave,
  withdrawExtraHours,
  issueContract,
  issueOffer,
  markSyntheticPayrollSetup,
  recalculatePayRun,
  respondAssignment,
  respondOffer,
  setOnboardingTask,
  setShiftStatus,
  signContract,
  startOnboarding,
  updateShift,
} from "@/server/actions/workforce";
import { submitSandboxPayment } from "@/server/actions/payroll-sandbox";
import { displayTimeZone, zonedParts } from "@/lib/workforce/intervals";

type Res = { ok: boolean; error?: string };

/** Specific outcome message, never a generic "Done". */
export function ActButton({
  label,
  action,
  variant = "primary",
  successMessage,
}: {
  label: string;
  action: () => Promise<Res>;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  successMessage?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await action();
          if (res.ok) {
            toast.success(successMessage ?? `${label} — completed`);
            router.refresh();
          } else toast.error(res.error ?? "Something went wrong.");
        })
      }
    >
      {pending ? "Working…" : label}
    </Button>
  );
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function CreateShiftForm({
  workplaces,
  defaultDate = "",
  defaultWorkplaceId,
  defaultStart = "09:00",
  defaultEnd = "17:00",
  employeeId,
  employeeName,
  employeeRole,
  availabilitySummary,
  weekMonday,
  onCreated,
}: {
  workplaces: { id: string; label: string }[];
  defaultDate?: string;
  defaultWorkplaceId?: string;
  defaultStart?: string;
  defaultEnd?: string;
  employeeId?: string;
  employeeName?: string;
  employeeRole?: string;
  /** Plain-language weekly availability for the selected worker. */
  availabilitySummary?: string;
  weekMonday?: string;
  onCreated?: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState(defaultDate);
  const [from, setFrom] = useState(defaultStart);
  const [to, setTo] = useState(defaultEnd);
  const [role, setRole] = useState(employeeRole || "Retail Team Member");
  const [headcount, setHeadcount] = useState(employeeId ? 1 : 3);
  const [wp, setWp] = useState(defaultWorkplaceId ?? workplaces[0]?.id ?? "wp_main");
  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await createShift({
            workplaceId: wp,
            workplaceLabel: workplaces.find((w) => w.id === wp)?.label ?? "",
            roleTitle: role,
            date,
            startMinutes: toMin(from),
            endMinutes: toMin(to),
            requiredHeadcount: headcount,
            requiredSkills: ["Customer service"],
            employeeId,
          });
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          if (res.data?.outsideAvailability) {
            toast.success("Shift created — worker notified to confirm (outside their availability)");
          } else if (employeeId) {
            toast.success(`Shift created and proposed to ${employeeName ?? "team member"}`);
          } else {
            toast.success("Shift created as draft");
          }
          onCreated?.();
          const week = weekMonday || date;
          const params = new URLSearchParams();
          if (week) params.set("week", week);
          params.set("date", date);
          if (wp) params.set("workplaceId", wp);
          if (res.data?.shiftId) params.set("shiftId", res.data.shiftId);
          router.replace(`/employer/roster?${params.toString()}`);
          router.refresh();
        });
      }}
    >
      <Field label="Workplace" htmlFor="wf-wp">
        <select id="wf-wp" className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm" value={wp} onChange={(e) => setWp(e.target.value)}>
          {workplaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Role" htmlFor="wf-role">
        <Input id="wf-role" value={role} onChange={(e) => setRole(e.target.value)} />
      </Field>
      <Field label="People needed" htmlFor="wf-hc">
        <Input id="wf-hc" type="number" min={1} value={headcount} onChange={(e) => setHeadcount(Number(e.target.value))} disabled={Boolean(employeeId)} />
      </Field>
      <Field label="Date" htmlFor="wf-date" required>
        <Input id="wf-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Start" htmlFor="wf-from">
        <Input id="wf-from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
      <Field label="End" htmlFor="wf-to">
        <Input id="wf-to" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      {availabilitySummary ? (
        <div className="sm:col-span-3 rounded-md border border-border bg-surface-subtle px-3 py-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Submitted availability: </span>
          {availabilitySummary}
        </div>
      ) : null}
      <div className="sm:col-span-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : employeeId ? "Create & propose shift" : "Create shift (draft)"}
        </Button>
      </div>
    </form>
  );
}

export function ShiftActions({ shiftId, status, revision }: { shiftId: string; status: string; revision: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <span className="flex flex-wrap gap-1.5">
      {status === "draft" ? <ActButton label="Publish" action={() => setShiftStatus(shiftId, "published")} /> : null}
      {status !== "cancelled" ? <ActButton label="Cancel shift" variant="ghost" action={() => setShiftStatus(shiftId, "cancelled")} /> : null}
      <Button
        type="button"
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Delete this shift permanently? Assigned workers will be notified. This cannot be undone.")) return;
          start(async () => {
            const res = await deleteShift(shiftId);
            if (res.ok) {
              toast.success("Shift deleted");
              router.replace("/employer/roster");
              router.refresh();
            } else toast.error(res.error);
          });
        }}
      >
        {pending ? "Deleting…" : "Delete shift"}
      </Button>
      <ActButton label="Request external cover" variant="secondary" action={() => createRecruitmentRequest(shiftId, "")} />
      <span className="sr-only">revision {revision}</span>
    </span>
  );
}

export function EditShiftForm({
  shift,
  workplaces,
}: {
  shift: {
    id: string;
    revision: number;
    workplaceId: string;
    workplaceLabel: string;
    roleTitle: string;
    startsAt: string;
    endsAt: string;
    requiredHeadcount: number;
    timezone: string;
    status: string;
  };
  workplaces: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const timeZone = displayTimeZone(shift.timezone);
  const startZ = zonedParts(shift.startsAt, timeZone);
  const endZ = zonedParts(shift.endsAt, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [date, setDate] = useState(startZ.date);
  const [from, setFrom] = useState(`${pad(Math.floor(startZ.minutes / 60))}:${pad(startZ.minutes % 60)}`);
  const [to, setTo] = useState(`${pad(Math.floor(endZ.minutes / 60))}:${pad(endZ.minutes % 60)}`);
  const [role, setRole] = useState(shift.roleTitle);
  const [headcount, setHeadcount] = useState(shift.requiredHeadcount);
  const [wp, setWp] = useState(shift.workplaceId);
  if (shift.status === "cancelled") return null;
  if (!open) {
    return (
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Edit shift
      </Button>
    );
  }
  return (
    <form
      className="mt-2 grid gap-2 rounded-lg border border-border bg-surface-subtle p-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await updateShift({
            shiftId: shift.id,
            expectedRevision: shift.revision,
            workplaceId: wp,
            workplaceLabel: workplaces.find((w) => w.id === wp)?.label ?? shift.workplaceLabel,
            roleTitle: role,
            date,
            startMinutes: toMin(from),
            endMinutes: toMin(to),
            requiredHeadcount: headcount,
          });
          if (res.ok) {
            toast.success("Shift updated");
            setOpen(false);
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <Field label="Workplace" htmlFor={`edit-wp-${shift.id}`}>
        <select id={`edit-wp-${shift.id}`} className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm" value={wp} onChange={(e) => setWp(e.target.value)}>
          {workplaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Role" htmlFor={`edit-role-${shift.id}`}>
        <Input id={`edit-role-${shift.id}`} value={role} onChange={(e) => setRole(e.target.value)} />
      </Field>
      <Field label="People needed" htmlFor={`edit-hc-${shift.id}`}>
        <Input id={`edit-hc-${shift.id}`} type="number" min={1} value={headcount} onChange={(e) => setHeadcount(Number(e.target.value))} />
      </Field>
      <Field label="Date" htmlFor={`edit-date-${shift.id}`}>
        <Input id={`edit-date-${shift.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Start" htmlFor={`edit-from-${shift.id}`}>
        <Input id={`edit-from-${shift.id}`} type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
      <Field label="End" htmlFor={`edit-to-${shift.id}`}>
        <Input id={`edit-to-${shift.id}`} type="time" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AssignButton({
  shiftId,
  employeeId,
  label,
  allowOutsideAvailability = false,
}: {
  shiftId: string;
  employeeId: string;
  label: string;
  allowOutsideAvailability?: boolean;
}) {
  return (
    <ActButton
      label={label}
      variant="secondary"
      successMessage={
        allowOutsideAvailability
          ? "Proposed outside availability — worker notified to confirm"
          : "Cover proposed — it counts only after the employee accepts and you confirm"
      }
      action={() => assignInternal(shiftId, employeeId, undefined, allowOutsideAvailability)}
    />
  );
}

export function ConfirmAssignmentButton({ assignmentId, version }: { assignmentId: string; version: number }) {
  return <ActButton label="Confirm cover" successMessage="Cover confirmed — the gap is now reduced" action={() => confirmAssignment(assignmentId, version)} />;
}

/** Employer: say no to a shift someone accepted or picked up. It reopens for pick up. */
export function DeclineAcceptedButton({ assignmentId, version }: { assignmentId: string; version: number }) {
  return <ActButton label="Decline" variant="ghost" successMessage="Declined — the shift is open for pick up again" action={() => declineAcceptedAssignment({ assignmentId, expectedVersion: version })} />;
}

export function AssignmentRespondButtons({ assignmentId }: { assignmentId: string }) {
  return (
    <span className="flex gap-1.5">
      <ActButton label="Accept shift" successMessage="Accepted — your employer still needs to confirm" action={() => respondAssignment(assignmentId, true)} />
      <ActButton label="Decline" variant="ghost" successMessage="Declined" action={() => respondAssignment(assignmentId, false)} />
    </span>
  );
}

export function RequestActions({ requestId, status }: { requestId: string; status: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {status === "submitted" ? (
        <>
          <ActButton label="Approve" action={() => decideRecruitmentRequest(requestId, true)} />
          <ActButton label="Reject" variant="ghost" action={() => decideRecruitmentRequest(requestId, false)} />
        </>
      ) : null}
      {status === "approved" || status === "recruiting" ? (
        <ActButton
          label={status === "recruiting" ? "Open linked job (retry-safe)" : "Create / link job"}
          action={async () => {
            const r = await convertRequestToJob(requestId);
            return r.ok ? { ok: true } : r;
          }}
        />
      ) : null}
    </span>
  );
}

export function IssueOfferForm({ applications }: { applications: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [appId, setAppId] = useState(applications[0]?.id ?? "");
  const [pay, setPay] = useState("32.00");
  const [startDate, setStartDate] = useState("");
  if (!applications.length) return <p className="text-sm text-muted-foreground">No applications available to offer.</p>;
  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await issueOffer(appId, Math.round(Number(pay) * 100), startDate);
          if (res.ok) {
            toast.success("Offer issued");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <Field label="Application" htmlFor="of-app">
        <select id="of-app" className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm" value={appId} onChange={(e) => setAppId(e.target.value)}>
          {applications.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Pay $/hr (synthetic)" htmlFor="of-pay">
        <Input id="of-pay" type="number" step="0.01" value={pay} onChange={(e) => setPay(e.target.value)} />
      </Field>
      <Field label="Start date" htmlFor="of-start">
        <Input id="of-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </Field>
      <div className="flex items-end">
        <Button type="submit" disabled={pending}>
          Issue offer
        </Button>
      </div>
    </form>
  );
}

export function OfferEmployerActions({ offerId, status, canIssueContract, canStartOnboarding }: { offerId: string; status: string; canIssueContract: boolean; canStartOnboarding: boolean }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {status === "accepted" && canIssueContract ? <ActButton label="Issue contract (synthetic template)" variant="secondary" action={() => issueContract(offerId)} /> : null}
      {status === "accepted" && canStartOnboarding ? (
        <ActButton
          label="Start onboarding"
          action={async () => {
            let overwriteConflictingTerms = false;
            let chosenWorkplaceIds: string[] | undefined;
            let last: Awaited<ReturnType<typeof startOnboarding>> = await startOnboarding(offerId);
            for (let attempt = 0; attempt < 3 && !last.ok; attempt++) {
              const err = last.error ?? "";
              const workplaceIds = [...err.matchAll(/\[workplace:([^\]]+)\]/g)].map((m) => m[1]!).filter(Boolean);
              if (workplaceIds.length === 1 && !chosenWorkplaceIds?.length) {
                const label = err.replace(/\s*\[workplace:[^\]]+\]/g, "").trim();
                if (!window.confirm(`${label}\n\nConfirm this workplace for the employment record?`)) return last;
                chosenWorkplaceIds = [workplaceIds[0]!];
                last = await startOnboarding(offerId, { overwriteConflictingTerms, chosenWorkplaceIds });
                continue;
              }
              if (/conflict/i.test(err) && !overwriteConflictingTerms) {
                if (!window.confirm(`${err}\n\nOverwrite conflicting employment terms with the accepted offer?`)) return last;
                overwriteConflictingTerms = true;
                last = await startOnboarding(offerId, { overwriteConflictingTerms, chosenWorkplaceIds });
                continue;
              }
              break;
            }
            return last;
          }}
        />
      ) : null}
    </span>
  );
}

export function EmployeeEmployerActions({ employeeId, tasks }: { employeeId: string; tasks: { id: string; label: string; status: string }[] }) {
  return (
    <div className="space-y-2">
      <ul className="space-y-1 text-sm">
        {tasks.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2">
            <span className="flex-1">
              {t.label} — {t.status.replaceAll("_", " ")}
            </span>
            <ActButton label="Mark reviewed" variant="secondary" action={() => setOnboardingTask(t.id, "reviewed")} />
            <ActButton label="Needs changes" variant="ghost" action={() => setOnboardingTask(t.id, "needs_changes")} />
          </li>
        ))}
      </ul>
      <span className="flex flex-wrap gap-1.5">
        <ActButton label="Mark synthetic payroll setup" variant="secondary" action={() => markSyntheticPayrollSetup(employeeId)} />
        <ActButton label="Accept payroll handoff" variant="secondary" action={() => acceptPayrollHandoff(employeeId)} />
        <ActButton label="Activate employee" action={() => activateEmployee(employeeId, false)} />
        <ActButton label="Activate with payroll blockers (audited)" variant="ghost" action={() => activateEmployee(employeeId, true)} />
      </span>
    </div>
  );
}

export function TimesheetEmployerActions({ timesheetId, status }: { timesheetId: string; status: string }) {
  if (status !== "submitted") return null;
  return (
    <span className="flex gap-1.5">
      <ActButton label="Approve" action={() => decideTimesheet(timesheetId, true)} />
      <ReturnTimesheetButton timesheetId={timesheetId} />
    </span>
  );
}

function ReturnTimesheetButton({ timesheetId }: { timesheetId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm">
          Return
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Return timesheet"
        description="The employee can edit the hours and submit again. Returned hours are left out of the pay run."
      >
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const note = reason.trim();
            if (!note) {
              toast.error("Add a reason so the employee knows what to fix.");
              return;
            }
            start(async () => {
              const res = await decideTimesheet(timesheetId, false, note);
              if (res.ok) {
                toast.success("Timesheet returned");
                setOpen(false);
                setReason("");
                router.refresh();
              } else toast.error(res.error);
            });
          }}
        >
          <Field label="Reason" htmlFor={`return-${timesheetId}`} required>
            <Input
              id={`return-${timesheetId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="What should they correct?"
              required
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Returning…" : "Return timesheet"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PayrollActions({
  payRunId,
  status,
  paymentStatus,
}: {
  payRunId: string;
  status?: string;
  /** Separate from pay-run finalise status. */
  paymentStatus?: string;
}) {
  const router = useRouter();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {status === "calculated" ? (
        <ActButton
          label="Finalise pay run"
          variant="secondary"
          successMessage="Pay run finalised — payslips issued. Wages are not paid."
          action={() => approvePayRun(payRunId)}
        />
      ) : null}
      {status === "calculated" || status === "needs_recalculation" ? (
        <ActButton
          label="Recalculate"
          variant="ghost"
          successMessage="Recalculated from current approved inputs"
          action={async () => {
            const r = await recalculatePayRun(payRunId);
            if (!r.ok || !r.data?.payRunId) return r.ok ? { ok: false, error: "Recalculation failed." } : r;
            router.push(`/employer/payroll/pay-runs/${r.data.payRunId}`);
            return { ok: true };
          }}
        />
      ) : null}
      {status !== "finalised" && status !== "cancelled" ? (
        <ActButton label="Cancel draft (release time)" variant="ghost" successMessage="Draft cancelled — reserved timesheets released" action={() => cancelPayRun(payRunId)} />
      ) : null}
      {status === "finalised" && paymentStatus !== "settled" ? (
        <ActButton
          label="Submit sandbox payment"
          variant="secondary"
          successMessage="Sandbox payment recorded (never real money) — status separate from finalise"
          action={async () => {
            const r = await submitSandboxPayment({ payRunId, confirmSandbox: true });
            return r.ok ? { ok: true } : r;
          }}
        />
      ) : null}
      {paymentStatus ? <span className="bg-muted/40 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">Payment: {paymentStatus} (separate from finalise)</span> : null}
    </span>
  );
}

type CoverPlanData = {
  gaps: { startsAt: string; endsAt: string; missing: number }[];
  uncoveredWorkerMinutes: number;
  plan: {
    contributions: { personId: string; name: string; kind: string; minutes: number; contingent: boolean; intervals: { startsAt: string; endsAt: string }[] }[];
    coveredWorkerMinutes: number;
    remaining: { missing: number }[];
    remainingWorkerMinutes: number;
    why: string;
  };
  alternatives: { coveredWorkerMinutes: number }[];
};

/** Fill these hours: explainable cover plan for the actual uncovered intervals. */
export function CoverPlanPanel({ shiftId }: { shiftId: string }) {
  const [pending, start] = useTransition();
  const [data, setData] = useState<CoverPlanData | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    start(async () => {
      const res = await getCoverPlan(shiftId);
      if (res.ok && res.data) setData(res.data as CoverPlanData);
      else setError(res.ok ? "No plan available." : res.error);
    });
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">Fill these hours</p>
        <Button size="sm" variant="secondary" disabled={pending} onClick={load}>
          {pending ? "Checking…" : "Review cover plan"}
        </Button>
        {data ? (
          <ActButton
            label="Approve this plan"
            successMessage="Plan approved — proposals prepared; nothing is hired or confirmed yet"
            action={async () => {
              const r = await approveCoverPlan(shiftId);
              return r.ok ? { ok: true } : r;
            }}
          />
        ) : null}
      </div>
      {error ? <p className="mt-2 text-sm text-danger-fg">{error}</p> : null}
      {data ? (
        <div className="mt-2 space-y-2 text-sm">
          <p>
            Confirmed shortage: {Math.round((data.uncoveredWorkerMinutes / 60) * 10) / 10} uncovered worker-hours across {data.gaps.length} interval{data.gaps.length > 1 ? "s" : ""}. People already confirmed or proposed are not counted again. Internal staff are considered first,
            then opted-in candidates. Ranking uses coverage, eligibility and preference fit only — never protected characteristics. The search is a transparent heuristic, not a guaranteed optimum.
          </p>
          <p className="text-muted-foreground">{data.plan.why}</p>
          <ul className="space-y-1">
            {data.plan.contributions.map((c) => (
              <li key={c.personId} className="flex flex-wrap gap-2">
                <span className="font-medium">{c.name}</span>
                <span>{c.kind === "internal" ? "existing staff" : "opted-in candidate"}</span>
                <span>{Math.round(c.minutes)} min</span>
                {c.contingent ? <span className="text-warning-fg">potential cover — needs a response</span> : <span className="text-muted-foreground">potential cover — not confirmed staffing</span>}
              </li>
            ))}
          </ul>
          {data.plan.remainingWorkerMinutes > 0 ? (
            <p className="text-warning-fg">
              Still uncovered after this plan: {Math.round(data.plan.remainingWorkerMinutes)} worker-minutes. Approving prepares internal proposals and one recruitment request for the remainder —
              publishing stays a separate step.
            </p>
          ) : (
            <p className="text-muted-foreground">Potential cover matches the confirmed shortage only after people accept and a manager confirms. Proposals do not remove the gap.</p>
          )}
          <p className="text-xs text-muted-foreground">Cost: not verified (no reviewed rates/awards applied). Candidate acceptance and employer approval remain explicit.</p>
        </div>
      ) : null}
    </div>
  );
}

type RosterDraftData = {
  proposals: { shiftId: string; name: string; startsAt: string; endsAt: string }[];
  uncovered: { shiftId: string; roleTitle: string; uncoveredWorkerMinutes: number }[];
  unmetMinimums: { name: string; shortfallMinutes: number }[];
  reasons: { shiftId: string; message: string }[];
  method: string;
};

/** Draft roster builder: preview first; applying creates proposals only (confirmation is separate). */
export function RosterDraftPanel({ canEdit, defaultFrom = "", defaultTo = "" }: { canEdit: boolean; defaultFrom?: string; defaultTo?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [data, setData] = useState<RosterDraftData | null>(null);
  const [error, setError] = useState("");
  const preview = () =>
    start(async () => {
      const res = await previewRosterDraft(from, to);
      if (res.ok && res.data) {
        setData(res.data as RosterDraftData);
        setError("");
      } else setError(res.ok ? "No preview available." : res.error);
    });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="From" htmlFor="rb-from" required>
          <Input id="rb-from" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" htmlFor="rb-to" required>
          <Input id="rb-to" type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="button" variant="secondary" disabled={pending || !from || !to} onClick={preview}>
            {pending ? "Building…" : "Preview draft"}
          </Button>
          {canEdit && data ? (
            <ActButton
              label="Create proposals"
              successMessage="Draft proposals created — employees still respond and you confirm"
              action={async () => {
                const r = await applyRosterDraft(from, to);
                return r.ok ? { ok: true } : r;
              }}
            />
          ) : null}
        </div>
      </div>
      {error ? <p className="text-sm text-danger-fg">{error}</p> : null}
      {data ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">{data.method}</p>
          {data.proposals.length ? (
            <ul className="space-y-1">
              {data.proposals.map((p, i) => (
                <li key={i}>
                  <span className="font-medium">{p.name}</span> — {new Date(p.startsAt).toLocaleString("en-AU")} – {new Date(p.endsAt).toLocaleString("en-AU")}
                </li>
              ))}
            </ul>
          ) : (
            <p>No proposals: no eligible employees for the uncovered demand in this window.</p>
          )}
          {data.uncovered.map((u) => (
            <p key={u.shiftId} className="text-warning-fg">
              {u.roleTitle}: still {Math.round(u.uncoveredWorkerMinutes)} uncovered worker-minutes after the draft.
            </p>
          ))}
          {data.unmetMinimums.map((u) => (
            <p key={u.name} className="text-warning-fg">
              {u.name} is {Math.round((u.shortfallMinutes / 60) * 10) / 10}h below their contracted minimum this week — an obligation to review, separate from shift demand.
            </p>
          ))}
          {data.reasons.map((r) => (
            <p key={r.shiftId} className="text-xs text-muted-foreground">
              {r.message}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export { LeaveEmployerActions, LeaveEmployeeActions } from "@/components/workforce/leave-decision-actions";

export function ExtraHoursEmployerActions({ requestId }: { requestId: string }) {
  return (
    <span className="flex gap-1.5">
      <ActButton label="Approve" successMessage="Approved — still needs your confirmation on the roster before it counts as cover" action={() => decideExtraHours(requestId, true)} />
      <ActButton label="Decline" variant="ghost" successMessage="Request declined" action={() => decideExtraHours(requestId, false)} />
    </span>
  );
}

// ------------------------------------------------ employee self-service
export function OfferRespondButtons({ offerId, revision }: { offerId: string; revision: number }) {
  return (
    <span className="flex gap-1.5">
      <ActButton label="Accept offer" action={() => respondOffer(offerId, revision, true)} />
      <ActButton label="Decline" variant="ghost" action={() => respondOffer(offerId, revision, false)} />
    </span>
  );
}

export function SignContractForm({ contractId }: { contractId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await signContract(contractId, name, consent);
          if (res.ok) {
            toast.success("Signed (synthetic demo)");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <Field label="Type full name (synthetic signing)" htmlFor={`sign-${contractId}`}>
        <Input id={`sign-${contractId}`} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <label className="flex items-center gap-2 pb-2 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I consent to electronic signing
      </label>
      <Button type="submit" disabled={pending}>
        Sign contract
      </Button>
    </form>
  );
}

export function LeaveForm({
  employmentId,
  annualRemaining = 0,
  personalRemaining = 0,
  annualAssigned = 0,
  personalAssigned = 0,
}: {
  employmentId?: string;
  annualRemaining?: number;
  personalRemaining?: number;
  annualAssigned?: number;
  personalAssigned?: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"annual" | "sick" | "carers" | "unpaid" | "other">("annual");
  const [hours, setHours] = useState("");
  const absence = kind === "sick" || kind === "carers";
  const paid = kind === "annual" || kind === "sick" || kind === "carers";
  const remaining = kind === "annual" ? annualRemaining : personalRemaining;
  const assigned = kind === "annual" ? annualAssigned : personalAssigned;
  const requested = Number(hours);
  const overBalance = paid && Number.isFinite(requested) && requested > remaining + 0.00001;
  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const nextKind = String(fd.get("kind") || kind) as typeof kind;
        const from = String(fd.get("from") || "").trim();
        const to = String(fd.get("to") || "").trim();
        const note = String(fd.get("note") || "").trim();
        const nextAbsence = nextKind === "sick" || nextKind === "carers";
        start(async () => {
          const taken = Number(String(fd.get("hours") || ""));
          if ((nextKind === "annual" || nextKind === "sick" || nextKind === "carers") && !(taken > 0)) {
            toast.error("Enter how many hours to take from the remaining balance.");
            return;
          }
          const res = await requestLeave({
            employmentId,
            kind: nextKind,
            startsAt: new Date(from).toISOString(),
            endsAt: new Date(to).toISOString(),
            note: note || undefined,
            reportedAbsence: nextAbsence,
            hours: nextKind === "annual" || nextKind === "sick" || nextKind === "carers" ? taken : undefined,
          });
          if (res.ok) {
            toast.success(nextAbsence ? "Absence reported to your manager" : "Leave requested");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <Field label="Type" htmlFor="lv-kind">
        <select
          id="lv-kind"
          name="kind"
          className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="annual">Annual leave (request)</option>
          <option value="sick">Sick leave (report absence)</option>
          <option value="carers">Carer&rsquo;s leave (report absence)</option>
          <option value="unpaid">Unpaid leave (request)</option>
          <option value="other">Other</option>
        </select>
      </Field>
      <Field label="From" htmlFor="lv-from" required>
        <Input id="lv-from" name="from" type="datetime-local" required defaultValue="" />
      </Field>
      <Field label="To" htmlFor="lv-to" required>
        <Input id="lv-to" name="to" type="datetime-local" required defaultValue="" />
      </Field>
      <Field label="Note (optional, private to your manager)" htmlFor="lv-note">
        <Input id="lv-note" name="note" defaultValue="" />
      </Field>
      {paid ? (
        <Field label="Hours" htmlFor="lv-hours">
          <Input id="lv-hours" name="hours" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
      ) : null}
      <div className="flex items-end">
        <Button type="submit" disabled={pending || overBalance}>
          {absence ? "Report absence" : "Request leave"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-4">
        {paid
          ? `${kind === "annual" ? "Annual" : "Personal"} leave remaining: ${remaining} hours.${assigned === 0 ? " Your employer has not assigned hours yet." : ""} A request can only take hours that are still remaining.`
          : "Unpaid and other leave are not taken from a paid balance."}{" "}
        Partial days use the actual start and end times. Medical details never appear on the roster or in team chat.
        {overBalance ? ` This is more than the ${remaining} hours remaining.` : ""}
      </p>
    </form>
  );
}

export function ExtraHoursButtons({ shiftId, requestId, status }: { shiftId?: string; requestId?: string; status?: string }) {
  if (requestId && status === "pending") return <ActButton label="Withdraw request" variant="ghost" successMessage="Request withdrawn" action={() => withdrawExtraHours(requestId)} />;
  if (shiftId)
    return (
      <ActButton
        label="Request these hours"
        variant="secondary"
        successMessage="Requested — your manager decides; nothing is assigned yet"
        action={async () => {
          const r = await requestExtraHours(shiftId);
          return r.ok ? { ok: true } : r;
        }}
      />
    );
  return null;
}

export function TaskSubmitButton({ taskId }: { taskId: string }) {
  return <ActButton label="Mark submitted" variant="secondary" action={() => setOnboardingTask(taskId, "submitted")} />;
}

function clockMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function TimesheetForm({
  employeeId,
  confirmation = null,
  workplaceIndustry = null,
  unpaidMealMinutes = null,
}: {
  employeeId?: string;
  confirmation?: InstrumentConfirmation | null;
  workplaceIndustry?: WorkplaceIndustry | null;
  unpaidMealMinutes?: number | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("17:00");
  const [breakFrom, setBreakFrom] = useState("");
  const [breakTo, setBreakTo] = useState("");
  const [brk, setBrk] = useState(0);
  const breakPreview = useMemo(() => {
    const startMin = clockMinutes(from);
    const endMin = clockMinutes(to);
    if (startMin == null || endMin == null || endMin <= startMin) return null;
    const workedMinutes = endMin - startMin;
    const manual = Boolean(breakFrom && breakTo) || brk > 0;
    const plan = payableFromWorkedMinutes({
      workedMinutes,
      confirmation,
      onDate: date || undefined,
      workplaceIndustry,
      unpaidMealMinutes,
    });
    return { workedMinutes, manual, plan };
  }, [from, to, breakFrom, breakTo, brk, confirmation, date, workplaceIndustry, unpaidMealMinutes]);
  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const breaks = breakFrom && breakTo ? [{ startsAt: new Date(`${date}T${breakFrom}:00`).toISOString(), endsAt: new Date(`${date}T${breakTo}:00`).toISOString(), paid: false }] : undefined;
          const res = await createTimesheet({
            employeeId,
            startsAt: new Date(`${date}T${from}:00`).toISOString(),
            endsAt: new Date(`${date}T${to}:00`).toISOString(),
            breaks,
            unpaidBreakMinutes: breaks ? undefined : brk,
          });
          if (res.ok) {
            toast.success("Timesheet submitted for approval");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <Field label="Work date" htmlFor="ts-date" required>
        <Input id="ts-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Start" htmlFor="ts-from">
        <Input id="ts-from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
      <Field label="End" htmlFor="ts-to">
        <Input id="ts-to" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      <Field label="Break start (optional)" htmlFor="ts-bfrom">
        <Input id="ts-bfrom" type="time" value={breakFrom} onChange={(e) => setBreakFrom(e.target.value)} />
      </Field>
      <Field label="Break end (optional)" htmlFor="ts-bto">
        <Input id="ts-bto" type="time" value={breakTo} onChange={(e) => setBreakTo(e.target.value)} />
      </Field>
      <Field label="Or unpaid break total (min)" htmlFor="ts-brk">
        <Input id="ts-brk" type="number" min={0} value={brk} onChange={(e) => setBrk(Number(e.target.value))} />
      </Field>
      <div className="flex items-end">
        <Button type="submit" disabled={pending}>
          Submit timesheet
        </Button>
      </div>
      {breakPreview ? (
        <p className="text-sm text-foreground sm:col-span-4">
          {(breakPreview.workedMinutes / 60).toFixed(2)} h at work
          {breakPreview.manual
            ? ". The break you entered is kept, and the award table is not applied over it."
            : breakPreview.plan.applied
              ? `. ${breakPreview.plan.summary}. Payable ${(breakPreview.plan.payableMinutes / 60).toFixed(2)} h.`
              : `. ${breakPreview.plan.summary} Payable hours stay equal to the hours at work.`}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground sm:col-span-4">
        Leave the break blank to use this workplace&apos;s Fair Work award. Retail meals can be 30 to 60 minutes. Hospitality and restaurant meals stay at the 30 minute minimum because those awards do not set a 60 minute cap. Paid rest is not deducted. A break you type is kept as entered, with no invented clock position. Time with no matching rostered shift is flagged for review.
      </p>
    </form>
  );
}
