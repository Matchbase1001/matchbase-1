import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { readinessFor, wf } from "@/server/services/workforce";
import { EmployeeEmployerActions, ExtraHoursEmployerActions, IssueOfferForm, LeaveEmployerActions, OfferEmployerActions } from "@/components/workforce/actions";

export const metadata: Metadata = { title: "People" };

export default async function EmployeesPage() {
  const ctx = await requireEmployer("employees:view");
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const offers = (state.offers ?? []).filter((o) => o.orgId === ctx.org.id);
  const applications = state.applications.filter((a) => a.orgId === ctx.org.id).slice(0, 50).map((a) => {
    const cand = state.candidates.find((c) => c.id === a.candidateId);
    const job = state.jobs.find((j) => j.id === a.jobId);
    return { id: a.id, label: `${cand?.fullName ?? a.candidateId} — ${job?.title ?? a.jobId}` };
  });
  const pendingLeave = employees.flatMap((e) => e.leave.filter((l) => l.status === "pending").map((l) => ({ e, l })));
  const pendingExtra = (state.extraHoursRequests ?? []).filter((r) => r.orgId === ctx.org.id && r.status === "pending");
  return (
    <>
      <PageHeader title="People" description="Your employees and their onboarding. Employees are distinct from employer team members and candidates. 'Hired' in the pipeline never activates someone — activation is explicit below. Managers see onboarding status, not payroll secrets." />
      {pendingLeave.length || pendingExtra.length ? (
        <Card className="mb-6"><CardHeader><CardTitle>Leave, absences & extra-hours requests</CardTitle><p className="text-sm text-muted-foreground">Approving leave records it against coverage (gaps recompute) — it does not by itself create paid entitlement, which depends on employment type and verified rules. Medical notes stay here, never on the roster.</p></CardHeader><CardContent className="space-y-2 text-sm">
          {pendingLeave.map(({ e, l }) => (
            <p key={l.id} className="flex flex-wrap items-center gap-2"><span className="font-medium">{e.fullName}</span><Badge tone="warning">{l.reportedAbsence ? "absence reported" : "leave requested"}</Badge><span>{l.kind} · {new Date(l.startsAt).toLocaleString("en-AU")} – {new Date(l.endsAt).toLocaleString("en-AU")}</span>{l.note ? <span className="text-muted-foreground">“{l.note}”</span> : null}{ctx.can("roster:edit") ? <LeaveEmployerActions leaveId={l.id} /> : null}</p>
          ))}
          {pendingExtra.map((r) => {
            const emp = employees.find((e) => e.id === r.employeeId);
            const shift = (state.shiftDemands ?? []).find((d) => d.id === r.shiftId);
            return <p key={r.id} className="flex flex-wrap items-center gap-2"><span className="font-medium">{emp?.fullName ?? r.employeeId}</span><Badge tone="warning">extra hours</Badge><span>{shift ? `${shift.roleTitle} · ${new Date(shift.startsAt).toLocaleString("en-AU")}` : r.shiftId}</span>{ctx.can("roster:edit") ? <ExtraHoursEmployerActions requestId={r.id} /> : null}</p>;
          })}
        </CardContent></Card>
      ) : null}
      {ctx.can("offers:issue") ? <Card className="mb-6"><CardHeader><CardTitle>Issue an offer</CardTitle></CardHeader><CardContent><IssueOfferForm applications={applications} /></CardContent></Card> : null}
      {offers.length ? (
        <Card className="mb-6"><CardHeader><CardTitle>Offers</CardTitle></CardHeader><CardContent><ul className="space-y-2 text-sm">
          {offers.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-2"><span className="font-medium">{o.roleTitle}</span><Badge>{o.status} · rev {o.revision}</Badge><span className="text-muted-foreground">expires {o.expiresAt.slice(0, 10)}</span><OfferEmployerActions offerId={o.id} status={o.status} /></li>)}
        </ul></CardContent></Card>
      ) : null}
      {!employees.length ? <EmptyState title="No employees yet" description="Accept an offer, then start onboarding to create the employee record (only once per offer)." /> : (
        <div className="space-y-4">
          {employees.map((e) => {
            const readiness = readinessFor(state, e);
            const tasks = (state.onboardingTasks ?? []).filter((t) => t.employeeId === e.id);
            return (
              <Card key={e.id} id={e.id}>
                <CardHeader><CardTitle className="flex flex-wrap gap-2">{e.fullName} <Badge tone={e.status === "active" ? "positive" : "warning"}>{e.status}</Badge></CardTitle>
                  <p className="text-sm text-muted-foreground">
                    {e.roleTitle} · starts {e.startDate} · {e.employmentTypes.join(", ")}
                    {e.sourceInvitationId ? " · via invitation" : null}
                    {e.sourceOfferId ? " · via offer" : null}
                  </p>
                </CardHeader>
                <CardContent className="space-y-3">
                  {readiness.blockers.length ? <div className="rounded-lg border border-warning-fg/30 bg-warning-bg p-3 text-sm text-warning-fg"><p className="font-medium">Payroll readiness blockers (activation ≠ payroll readiness)</p><ul className="list-disc pl-4">{readiness.blockers.map((b) => <li key={b.code}>{b.message} <span className="opacity-80">({b.owner})</span></li>)}</ul></div> : <p className="text-sm text-positive-fg">Payroll-ready for synthetic demonstration.</p>}
                  {ctx.can("onboarding:review") ? <EmployeeEmployerActions employeeId={e.id} tasks={tasks} /> : <ul className="text-sm">{tasks.map((t) => <li key={t.id}>{t.label} — {t.status.replaceAll("_", " ")}</li>)}</ul>}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
