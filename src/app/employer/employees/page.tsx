import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { readinessFor, wf } from "@/server/services/workforce";
import { EmployeeEmployerActions, IssueOfferForm, OfferEmployerActions } from "@/components/workforce/actions";

export const metadata: Metadata = { title: "Employees" };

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
  return (
    <>
      <PageHeader title="Employees & onboarding" description="Employees are distinct from employer team members and candidates. 'Hired' in the pipeline never activates someone — activation is explicit below. Managers see onboarding status, not payroll secrets." />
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
              <Card key={e.id}>
                <CardHeader><CardTitle className="flex flex-wrap gap-2">{e.fullName} <Badge tone={e.status === "active" ? "positive" : "warning"}>{e.status}</Badge></CardTitle>
                  <p className="text-sm text-muted-foreground">{e.roleTitle} · starts {e.startDate} · {e.employmentTypes.join(", ")}</p>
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
