import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { readinessFor, wf } from "@/server/services/workforce";
import { PayrollActions } from "@/components/workforce/actions";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";

export const metadata: Metadata = { title: "Payroll" };

const aud = (c: number) => `$${(c / 100).toFixed(2)}`;

export default async function PayrollPage() {
  const ctx = await requireEmployer("payroll:view");
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id).map((s) => ({ id: s.id, label: `${s.label} (${s.frequency})` }));
  const runs = (state.payRuns ?? []).filter((p) => p.orgId === ctx.org.id);
  const slips = (state.payslips ?? []).filter((p) => p.orgId === ctx.org.id);
  return (
    <>
      <PageHeader title="Payroll (synthetic demo)" description="Native Matchbase payroll demonstration with a synthetic rule pack. This is not award-correct, not ATO-calculated, and cannot produce live payment instructions. STP and super reporting are blocked/unconfigured — an ABA file would not pay super or lodge STP anyway." />
      <div className="mb-6 rounded-lg border border-warning-fg/30 bg-warning-bg p-3 text-sm text-warning-fg">
        Live payroll is blocked. Rule pack: {SYNTHETIC_RULE_PACK.label}. See Payroll compliance register for the evidence required to open live gates.
      </div>
      <Card className="mb-6"><CardHeader><CardTitle>Readiness by employee</CardTitle></CardHeader><CardContent>
        {!employees.length ? <EmptyState title="No employees" description="Onboard an employee to see computed readiness." /> : <ul className="space-y-2 text-sm">{employees.map((e) => { const r = readinessFor(state, e); return <li key={e.id}><span className="font-medium">{e.fullName}</span> — {r.payRunEligible ? <span className="text-positive-fg">pay-run eligible (synthetic)</span> : `${r.blockers.length} blocker(s): ${r.blockers.map((b) => b.code).join(", ")}`}</li>; })}</ul>}
      </CardContent></Card>
      <Card className="mb-6"><CardHeader><CardTitle>Prepare pay</CardTitle></CardHeader><CardContent className="space-y-3">
        <PayrollActions schedules={schedules} />
        {runs.map((r) => (
          <div key={r.id} className="rounded-lg border border-border p-3 text-sm">
            <p className="flex flex-wrap gap-2"><span className="font-medium">{r.periodStartsAt.slice(0, 10)} – {r.periodEndsAt.slice(0, 10)}</span><Badge tone={r.synthetic ? "warning" : "positive"}>{r.synthetic ? "SYNTHETIC" : "live"}</Badge><Badge>{r.status}</Badge><span>Gross {aud(r.totals.grossCents)} · Tax {aud(r.totals.taxCents)} · Super {aud(r.totals.superCents)} · Net {aud(r.totals.netCents)}</span></p>
            <div className="mt-2"><PayrollActions payRunId={r.id} status={r.status} /></div>
            <p className="mt-1 text-xs text-muted-foreground">Exporting never marks wages paid. External paid/reconciled status is tracked separately and is not set by a download.</p>
          </div>
        ))}
      </CardContent></Card>
      {slips.length ? <Card><CardHeader><CardTitle>Payslips (synthetic)</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-sm">{slips.map((s) => <li key={s.id}>{employees.find((e) => e.id === s.employeeId)?.fullName ?? s.employeeId} — gross {aud(s.grossCents)}, tax {aud(s.taxCents)}, super {aud(s.superCents)}, net {aud(s.netCents)} {s.synthetic ? "(SYNTHETIC)" : ""}</li>)}</ul></CardContent></Card> : null}
    </>
  );
}
