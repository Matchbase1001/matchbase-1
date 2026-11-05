"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/form-controls";
import {
  acceptPayrollHandoff,
  activateEmployee,
  applyRosterDraft,
  approveCoverPlan,
  approvePayRun,
  assignInternal,
  cancelPayRun,
  confirmAssignment,
  convertRequestToJob,
  createRecruitmentRequest,
  createShift,
  createSyntheticPayRun,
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
import { zonedParts } from "@/lib/workforce/intervals";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";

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
  const startZ = zonedParts(shift.startsAt, shift.timezone);
  const endZ = zonedParts(shift.endsAt, shift.timezone);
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
      <ActButton label="Return" variant="ghost" action={() => decideTimesheet(timesheetId, false, "Please correct and resubmit")} />
    </span>
  );
}

export function PayrollActions({
  payRunId,
  status,
  schedules,
  rulePacks,
  paymentStatus,
}: {
  payRunId?: string;
  status?: string;
  schedules?: { id: string; label: string }[];
  rulePacks?: { id: string; label: string }[];
  /** Separate from pay-run finalise status. */
  paymentStatus?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const defaultScheduleId = schedules?.[0]?.id ?? "";
  const defaultRulePackId = rulePacks?.[0]?.id ?? SYNTHETIC_RULE_PACK.id;
  if (!payRunId) {
    return (
      <form
        className="grid gap-3 sm:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const periodStart = String(fd.get("periodStart") || "").trim() || undefined;
          const periodEnd = String(fd.get("periodEnd") || "").trim() || undefined;
          const payDate = String(fd.get("payDate") || "").trim() || undefined;
          const nextScheduleId = String(fd.get("payScheduleId") || "").trim() || undefined;
          const nextRulePackId = String(fd.get("rulePackId") || "").trim() || undefined;
          start(async () => {
            const res = await createSyntheticPayRun({
              payScheduleId: nextScheduleId,
              periodStart,
              periodEnd,
              payDate,
              rulePackId: nextRulePackId,
            });
            if (res.ok) {
              toast.success("Draft prepared — timesheets reserved, not consumed (synthetic until pack is reviewed)");
              router.refresh();
            } else toast.error(res.error);
          });
        }}
      >
        <Field label="Pay schedule" htmlFor="pr-schedule">
          <select
            id="pr-schedule"
            name="payScheduleId"
            className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
            defaultValue={defaultScheduleId}
          >
            {(schedules ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rule pack" htmlFor="pr-pack">
          <select
            id="pr-pack"
            name="rulePackId"
            className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
            defaultValue={defaultRulePackId}
          >
            {(rulePacks ?? [{ id: SYNTHETIC_RULE_PACK.id, label: SYNTHETIC_RULE_PACK.label }]).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Period start" htmlFor="pr-from" required>
          <Input id="pr-from" name="periodStart" type="date" required defaultValue="" />
        </Field>
        <Field label="Period end" htmlFor="pr-to" required>
          <Input id="pr-to" name="periodEnd" type="date" required defaultValue="" />
        </Field>
        <Field label="Payday" htmlFor="pr-payday" required>
          <Input id="pr-payday" name="payDate" type="date" required defaultValue="" />
        </Field>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {pending ? "Preparing…" : "Prepare pay"}
          </Button>
        </div>
      </form>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {status === "calculated" ? (
        <ActButton
          label="Approve & finalise (different approver)"
          variant="secondary"
          successMessage="Pay run finalised — payslips issued (not paid; bank payment blocked in demo)"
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
            return r.ok ? { ok: true } : r;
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
      {paymentStatus ? <span className="bg-muted/40 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">Payment: {paymentStatus} (≠ finalise)</span> : null}
      <span className="rounded-md border border-warning-fg/30 bg-warning-bg px-2 py-1 text-xs text-warning-fg">
        Bank file (ABA) download is blocked until bank acceptance and payroll verification exist. Preparing or downloading never pays wages.
      </span>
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

export function LeaveForm({ employmentId }: { employmentId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"annual" | "sick" | "carers" | "unpaid" | "other">("annual");
  const absence = kind === "sick" || kind === "carers";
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
          const res = await requestLeave({
            employmentId,
            kind: nextKind,
            startsAt: new Date(from).toISOString(),
            endsAt: new Date(to).toISOString(),
            note: note || undefined,
            reportedAbsence: nextAbsence,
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
      <div className="flex items-end">
        <Button type="submit" disabled={pending}>
          {absence ? "Report absence" : "Request leave"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-4">
        Partial days: use the actual start/end times. Leave balances are not shown because entitlements depend on your employment type and applicable rules and are not yet verified here — your manager
        confirms what applies. Medical details never appear on the roster or in team chat.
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

export function TimesheetForm({ employeeId }: { employeeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("17:00");
  const [breakFrom, setBreakFrom] = useState("");
  const [breakTo, setBreakTo] = useState("");
  const [brk, setBrk] = useState(0);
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
      <p className="text-xs text-muted-foreground sm:col-span-4">
        Enter the actual break start/end when you know them. A minutes-only total is recorded as a total — no break position is invented. Time with no matching rostered shift is flagged for review.
      </p>
    </form>
  );
}
