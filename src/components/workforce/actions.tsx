"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/form-controls";
import {
  acceptPayrollHandoff, activateEmployee, approvePayRun, assignInternal, convertRequestToJob, createRecruitmentRequest,
  createShift, createSyntheticPayRun, createTimesheet, decideRecruitmentRequest, decideTimesheet, exportAba,
  issueContract, issueOffer, markSyntheticPayrollSetup, respondOffer, setOnboardingTask, setShiftStatus, signContract, startOnboarding,
} from "@/server/actions/workforce";

type Res = { ok: boolean; error?: string };

export function ActButton({ label, action, variant = "primary" }: { label: string; action: () => Promise<Res>; variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      size="sm"
      disabled={pending}
      onClick={() => start(async () => {
        const res = await action();
        if (res.ok) { toast.success("Done"); router.refresh(); } else toast.error(res.error ?? "Something went wrong.");
      })}
    >
      {pending ? "Working…" : label}
    </Button>
  );
}

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

export function CreateShiftForm({ workplaces }: { workplaces: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("17:00");
  const [role, setRole] = useState("Retail Team Member");
  const [headcount, setHeadcount] = useState(3);
  const [wp, setWp] = useState(workplaces[0]?.id ?? "wp_main");
  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => { e.preventDefault(); start(async () => {
        const res = await createShift({ workplaceId: wp, workplaceLabel: workplaces.find((w) => w.id === wp)?.label ?? "", roleTitle: role, date, startMinutes: toMin(from), endMinutes: toMin(to), requiredHeadcount: headcount, requiredSkills: ["Customer service"] });
        if (res.ok) { toast.success("Shift created as draft"); router.refresh(); } else toast.error(res.error);
      }); }}
    >
      <Field label="Workplace" htmlFor="wf-wp"><select id="wf-wp" className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm" value={wp} onChange={(e) => setWp(e.target.value)}>{workplaces.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select></Field>
      <Field label="Role" htmlFor="wf-role"><Input id="wf-role" value={role} onChange={(e) => setRole(e.target.value)} /></Field>
      <Field label="People needed" htmlFor="wf-hc"><Input id="wf-hc" type="number" min={1} value={headcount} onChange={(e) => setHeadcount(Number(e.target.value))} /></Field>
      <Field label="Date" htmlFor="wf-date" required><Input id="wf-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Start" htmlFor="wf-from"><Input id="wf-from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
      <Field label="End" htmlFor="wf-to"><Input id="wf-to" type="time" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      <div className="sm:col-span-3"><Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create shift (draft)"}</Button></div>
    </form>
  );
}

export function ShiftActions({ shiftId, status, revision }: { shiftId: string; status: string; revision: number }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {status === "draft" ? <ActButton label="Publish" action={() => setShiftStatus(shiftId, "published")} /> : null}
      {status !== "cancelled" ? <ActButton label="Cancel shift" variant="ghost" action={() => setShiftStatus(shiftId, "cancelled")} /> : null}
      <ActButton label="Request external cover" variant="secondary" action={() => createRecruitmentRequest(shiftId, "")} />
      <span className="sr-only">revision {revision}</span>
    </span>
  );
}

export function AssignButton({ shiftId, employeeId, label }: { shiftId: string; employeeId: string; label: string }) {
  return <ActButton label={label} variant="secondary" action={() => assignInternal(shiftId, employeeId)} />;
}

export function RequestActions({ requestId, status }: { requestId: string; status: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {status === "submitted" ? <><ActButton label="Approve" action={() => decideRecruitmentRequest(requestId, true)} /><ActButton label="Reject" variant="ghost" action={() => decideRecruitmentRequest(requestId, false)} /></> : null}
      {status === "approved" || status === "recruiting" ? <ActButton label={status === "recruiting" ? "Open linked job (retry-safe)" : "Create / link job"} action={async () => { const r = await convertRequestToJob(requestId); return r.ok ? { ok: true } : r; }} /> : null}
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
    <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const res = await issueOffer(appId, Math.round(Number(pay) * 100), startDate);
      if (res.ok) { toast.success("Offer issued"); router.refresh(); } else toast.error(res.error);
    }); }}>
      <Field label="Application" htmlFor="of-app"><select id="of-app" className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm" value={appId} onChange={(e) => setAppId(e.target.value)}>{applications.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
      <Field label="Pay $/hr (synthetic)" htmlFor="of-pay"><Input id="of-pay" type="number" step="0.01" value={pay} onChange={(e) => setPay(e.target.value)} /></Field>
      <Field label="Start date" htmlFor="of-start"><Input id="of-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>Issue offer</Button></div>
    </form>
  );
}

export function OfferEmployerActions({ offerId, status }: { offerId: string; status: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {status === "issued" || status === "accepted" ? <ActButton label="Issue contract (synthetic template)" variant="secondary" action={() => issueContract(offerId)} /> : null}
      {status === "accepted" ? <ActButton label="Start onboarding" action={() => startOnboarding(offerId)} /> : null}
    </span>
  );
}

export function EmployeeEmployerActions({ employeeId, tasks }: { employeeId: string; tasks: { id: string; label: string; status: string }[] }) {
  return (
    <div className="space-y-2">
      <ul className="space-y-1 text-sm">
        {tasks.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2"><span className="flex-1">{t.label} — {t.status.replaceAll("_", " ")}</span>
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
  return <span className="flex gap-1.5"><ActButton label="Approve" action={() => decideTimesheet(timesheetId, true)} /><ActButton label="Return" variant="ghost" action={() => decideTimesheet(timesheetId, false, "Please correct and resubmit")} /></span>;
}

export function PayrollActions({ payRunId, status }: { payRunId?: string; status?: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <ActButton label="Calculate synthetic pay run" action={async () => { const r = await createSyntheticPayRun(); return r.ok ? { ok: true } : r; }} />
      {payRunId && status === "calculated" ? <ActButton label="Approve & finalise (different approver)" variant="secondary" action={() => approvePayRun(payRunId)} /> : null}
      {payRunId ? <ActButton label="Download ABA (live)" variant="ghost" action={() => exportAba(payRunId)} /> : null}
    </span>
  );
}

// ------------------------------------------------ employee self-service
export function OfferRespondButtons({ offerId, revision }: { offerId: string; revision: number }) {
  return <span className="flex gap-1.5"><ActButton label="Accept offer" action={() => respondOffer(offerId, revision, true)} /><ActButton label="Decline" variant="ghost" action={() => respondOffer(offerId, revision, false)} /></span>;
}

export function SignContractForm({ contractId }: { contractId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const res = await signContract(contractId, name, consent);
      if (res.ok) { toast.success("Signed (synthetic demo)"); router.refresh(); } else toast.error(res.error);
    }); }}>
      <Field label="Type full name (synthetic signing)" htmlFor={`sign-${contractId}`}><Input id={`sign-${contractId}`} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I consent to electronic signing</label>
      <Button type="submit" disabled={pending}>Sign contract</Button>
    </form>
  );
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
  const [brk, setBrk] = useState(30);
  return (
    <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const res = await createTimesheet({ employeeId, startsAt: new Date(`${date}T${from}:00`).toISOString(), endsAt: new Date(`${date}T${to}:00`).toISOString(), unpaidBreakMinutes: brk });
      if (res.ok) { toast.success("Timesheet submitted"); router.refresh(); } else toast.error(res.error);
    }); }}>
      <Field label="Date" htmlFor="ts-date" required><Input id="ts-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Start" htmlFor="ts-from"><Input id="ts-from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
      <Field label="End" htmlFor="ts-to"><Input id="ts-to" type="time" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      <Field label="Unpaid break (min)" htmlFor="ts-brk"><Input id="ts-brk" type="number" min={0} value={brk} onChange={(e) => setBrk(Number(e.target.value))} /></Field>
      <div><Button type="submit" disabled={pending}>Submit timesheet</Button></div>
    </form>
  );
}
