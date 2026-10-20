import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { OfferRespondButtons, SignContractForm, TaskSubmitButton, TimesheetForm } from "@/components/workforce/actions";

export const metadata: Metadata = { title: "My employment" };

export default async function CandidateEmployeePage() {
  const { candidate, user } = await requireCandidate();
  const state = wf(db());
  const apps = state.applications.filter((a) => a.candidateId === candidate.id);
  const appIds = new Set(apps.map((a) => a.id));
  const offers = (state.offers ?? []).filter((o) => appIds.has(o.applicationId));
  const contracts = (state.contracts ?? []).filter((c) => offers.some((o) => o.id === c.offerId));
  const employee = (state.employees ?? []).find((e) => e.userId === user.id || e.candidateId === candidate.id);
  const tasks = employee ? (state.onboardingTasks ?? []).filter((t) => t.employeeId === employee.id) : [];
  const slips = employee ? (state.payslips ?? []).filter((p) => p.employeeId === employee.id) : [];
  const assignments = employee ? (state.shiftAssignments ?? []).filter((a) => a.employeeId === employee.id) : [];
  return (
    <>
      <PageHeader title="My employment" description="Offers, contracts, onboarding, shifts, timesheets and payslips. Signing here is a synthetic demonstration only — it is not a live legally-binding signing service." />
      {!offers.length && !employee ? <EmptyState title="Nothing here yet" description="When an employer issues you an offer, it will appear here. Applying never auto-creates an offer or a job." /> : null}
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
          <Card className="mb-4"><CardHeader><CardTitle className="flex flex-wrap gap-2">Onboarding — {employee.fullName} <Badge>{employee.status}</Badge></CardTitle></CardHeader>
            <CardContent><ul className="space-y-1.5 text-sm">{tasks.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-2"><span className="flex-1">{t.label} — {t.status.replaceAll("_", " ")}</span>{t.status === "not_started" || t.status === "needs_changes" ? <TaskSubmitButton taskId={t.id} /> : null}</li>)}</ul>
              <p className="mt-2 text-xs text-muted-foreground">Payroll setup in this demo records status only. Never enter a real TFN, bank account or super member number here.</p>
            </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>My shifts</CardTitle></CardHeader><CardContent>{assignments.length ? <ul className="space-y-1 text-sm">{assignments.map((a) => <li key={a.id}>{new Date(a.startsAt).toLocaleString("en-AU")} – {new Date(a.endsAt).toLocaleString("en-AU")} · {a.status}</li>)}</ul> : <p className="text-sm text-muted-foreground">No shifts assigned yet.</p>}</CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Submit timesheet</CardTitle></CardHeader><CardContent><TimesheetForm employeeId={employee.id} /></CardContent></Card>
          {slips.length ? <Card><CardHeader><CardTitle>My payslips (synthetic)</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-sm">{slips.map((s) => <li key={s.id}>Gross ${(s.grossCents / 100).toFixed(2)} · tax ${(s.taxCents / 100).toFixed(2)} · super ${(s.superCents / 100).toFixed(2)} · net ${(s.netCents / 100).toFixed(2)} (SYNTHETIC)</li>)}</ul></CardContent></Card> : null}
        </>
      ) : null}
    </>
  );
}
