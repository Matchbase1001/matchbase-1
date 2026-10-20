import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { employmentsFor, resolveEmployment } from "@/server/auth/employee";
import { employeeTodayTasks } from "@/server/services/today";
import { AssignmentRespondButtons, ExtraHoursButtons, LeaveForm, OfferRespondButtons, SignContractForm, TaskSubmitButton, TimesheetForm } from "@/components/workforce/actions";
import { gapQueue } from "@/server/services/workforce";

export const metadata: Metadata = { title: "My employment" };

export default async function CandidateEmployeePage({ searchParams }: { searchParams: Promise<{ employment?: string }> }) {
  // Work portal access comes from an EMPLOYMENT record. An applicant/candidate
  // record is not required (imported employees, direct hires); application
  // identity stays separate and only unlocks the offer/contract sections.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const state = wf(db());
  const candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
  const apps = candidate ? state.applications.filter((a) => a.candidateId === candidate.id) : [];
  const appIds = new Set(apps.map((a) => a.id));
  const offers = (state.offers ?? []).filter((o) => appIds.has(o.applicationId));
  const contracts = (state.contracts ?? []).filter((c) => offers.some((o) => o.id === c.offerId));
  // Employee context is explicit: with multiple employers the person chooses;
  // we never silently act on the first record found.
  const employments = employmentsFor(state, user.id, candidate?.id);
  const { employment: requested } = await searchParams;
  const employee = resolveEmployment(state, user.id, candidate?.id, requested);
  const tasks = employee ? (state.onboardingTasks ?? []).filter((t) => t.employeeId === employee.id) : [];
  const slips = employee ? (state.payslips ?? []).filter((p) => p.employeeId === employee.id) : [];
  const assignments = employee ? (state.shiftAssignments ?? []).filter((a) => a.employeeId === employee.id) : [];
  return (
    <>
      <PageHeader title="My employment" description="Offers, contracts, onboarding, shifts, timesheets and payslips. Signing here is a synthetic demonstration only — it is not a live legally-binding signing service." />
      {!offers.length && !employee ? <EmptyState title="Nothing here yet" description="When an employer issues you an offer, it will appear here. Applying never auto-creates an offer or a job." /> : null}
      {employments.length > 1 ? (
        <Card className="mb-4"><CardHeader><CardTitle>Your employers</CardTitle></CardHeader><CardContent>
          <ul className="space-y-1 text-sm">{employments.map((e) => (
            <li key={e.id}><a className="underline" href={`/candidate/employee?employment=${e.id}`}>{e.roleTitle} — {state.organisations.find((o) => o.id === e.orgId)?.name ?? "Employer"}</a>{employee?.id === e.id ? " (selected)" : ""}</li>
          ))}</ul>
          {!employee ? <p className="mt-2 text-sm text-muted-foreground">Choose which employment to view — shifts, time and pay are kept separate per employer.</p> : null}
        </CardContent></Card>
      ) : null}
      {offers.map((o) => (
        <Card key={o.id} className="mb-4"><CardHeader><CardTitle className="flex flex-wrap gap-2">{o.roleTitle} <Badge>{o.status} · revision {o.revision}</Badge></CardTitle>
          <p className="text-sm text-muted-foreground">{o.workplaceLabel} · {o.employmentTypes.join(", ")} · starts {o.startDate} · {o.hoursPerWeek} hrs/week{o.payRateCents ? ` · $${(o.payRateCents / 100).toFixed(2)}/hr (synthetic)` : ""} · expires {o.expiresAt.slice(0, 10)}</p></CardHeader>
          {o.status === "issued" ? <CardContent><OfferRespondButtons offerId={o.id} revision={o.revision} /></CardContent> : null}
        </Card>
      ))}
      {contracts.map((c) => (
        <Card key={c.id} className="mb-4"><CardHeader><CardTitle className="flex flex-wrap gap-2">Contract <Badge>{c.status}</Badge><Badge tone="warning">synthetic template</Badge></CardTitle>
          <p className="text-sm text-muted-foreground">{c.legalEntity} · hash {c.contentHash.slice(0, 16)}… · template {c.templateId} v{c.templateVersion} ({c.templateStatus})</p></CardHeader>
          <CardContent className="space-y-3"><pre className="whitespace-pre-wrap rounded-lg bg-surface-subtle p-3 text-xs">{c.content}</pre>
            {c.status === "issued" ? <SignContractForm contractId={c.id} /> : null}
            {c.signatures.map((s, i) => <p key={i} className="text-sm">Signed by {s.signerName} at {s.signedAt} (synthetic) · hash {s.contentHash.slice(0, 16)}…</p>)}
          </CardContent>
        </Card>
      ))}
      {employee ? (
        <>
          <Card className="mb-4"><CardHeader><CardTitle>Today</CardTitle></CardHeader><CardContent>
            {(() => { const tasks = employeeTodayTasks(state, employee); return tasks.length ? <ul className="space-y-2 text-sm">{tasks.map((t) => <li key={t.id}><span className="font-medium">{t.title}</span> — {t.detail}</li>)}</ul> : <p className="text-sm text-muted-foreground">Nothing needs your action right now.</p>; })()}
          </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle className="flex flex-wrap gap-2">Onboarding — {employee.fullName} <Badge>{employee.status}</Badge></CardTitle></CardHeader>
            <CardContent><ul className="space-y-1.5 text-sm">{tasks.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-2"><span className="flex-1">{t.label} — {t.status.replaceAll("_", " ")}</span>{t.status === "not_started" || t.status === "needs_changes" ? <TaskSubmitButton taskId={t.id} /> : null}</li>)}</ul>
              <p className="mt-2 text-xs text-muted-foreground">Payroll setup in this demo records status only. Never enter a real TFN, bank account or super member number here.</p>
            </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>My shifts</CardTitle></CardHeader><CardContent>{assignments.length ? <ul className="space-y-1.5 text-sm">{assignments.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-2"><span>{new Date(a.startsAt).toLocaleString("en-AU")} – {new Date(a.endsAt).toLocaleString("en-AU")} · {a.status}</span>{a.status === "proposed" ? <AssignmentRespondButtons assignmentId={a.id} /> : null}{a.status === "accepted" ? <span className="text-muted-foreground">accepted — waiting for employer confirmation</span> : null}</li>)}</ul> : <p className="text-sm text-muted-foreground">No shifts assigned yet.</p>}</CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Leave & absences</CardTitle></CardHeader><CardContent className="space-y-3">
            <LeaveForm employmentId={employee.id} />
            {employee.leave.length ? <ul className="space-y-1 text-sm">{employee.leave.map((l) => <li key={l.id}>{l.kind} · {new Date(l.startsAt).toLocaleString("en-AU")} – {new Date(l.endsAt).toLocaleString("en-AU")} · <span className="font-medium">{l.status}</span>{l.reportedAbsence ? " (reported absence)" : ""}</li>)}</ul> : null}
          </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Extra hours</CardTitle></CardHeader><CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Open shifts at your employer that still need people. Requesting never assigns you — your manager decides, then confirms on the roster. Your other employers&rsquo; shifts are never shown here.</p>
            {(() => {
              const myRequests = (state.extraHoursRequests ?? []).filter((r) => r.employeeId === employee.id);
              const open = gapQueue(state, employee.orgId).filter((g) => new Date(g.startsAt) > new Date());
              return <>
                {open.length ? <ul className="space-y-1.5 text-sm">{open.map((g) => { const mine = myRequests.find((r) => r.shiftId === g.shiftId && r.status === "pending"); return <li key={g.key} className="flex flex-wrap items-center gap-2"><span>{g.roleTitle} · {new Date(g.startsAt).toLocaleString("en-AU")} – {new Date(g.endsAt).toLocaleString("en-AU")} · needs {g.missing} more</span>{mine ? <ExtraHoursButtons requestId={mine.id} status={mine.status} /> : <ExtraHoursButtons shiftId={g.shiftId} />}</li>; })}</ul> : <p className="text-sm text-muted-foreground">No open shifts right now.</p>}
                {myRequests.length ? <ul className="space-y-1 text-sm">{myRequests.map((r) => <li key={r.id}>Request · <span className="font-medium">{r.status}</span> · {new Date(r.createdAt).toLocaleDateString("en-AU")}</li>)}</ul> : null}
              </>;
            })()}
          </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Submit timesheet</CardTitle></CardHeader><CardContent><TimesheetForm employeeId={employee.id} /></CardContent></Card>
          <div id="pay">{slips.length ? <Card><CardHeader><CardTitle>My payslips (synthetic)</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-sm">{slips.map((s) => <li key={s.id}>Gross ${(s.grossCents / 100).toFixed(2)} · tax ${(s.taxCents / 100).toFixed(2)} · super ${(s.superCents / 100).toFixed(2)} · net ${(s.netCents / 100).toFixed(2)} (SYNTHETIC — an estimate until verified calculation exists; no bank-arrival promise)</li>)}</ul></CardContent></Card> : <Card><CardHeader><CardTitle>Pay</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">No payslips yet. Approved timesheets appear here once your employer finalises a pay run.</p></CardContent></Card>}</div>
        </>
      ) : null}
    </>
  );
}
