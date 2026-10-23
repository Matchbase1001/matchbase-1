import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { internalOptions, shiftGaps } from "@/server/services/workforce";
import { AssignButton, ConfirmAssignmentButton, CoverPlanPanel, CreateShiftForm, RosterDraftPanel, ShiftActions } from "@/components/workforce/actions";

export const metadata: Metadata = { title: "Roster" };

const fmt = (iso: string, tz: string) => new Intl.DateTimeFormat("en-AU", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export default async function RosterPage() {
  const ctx = await requireEmployer("roster:view");
  const state = db();
  const rows = shiftGaps(state, ctx.org.id);
  const workplaces = ctx.org.workplaces?.length ? ctx.org.workplaces : [{ id: "wp_main", label: ctx.org.headquarters || ctx.org.name }];
  return (
    <>
      <SectionSubnav label="Schedule views" items={[{ href: "/employer/roster", label: "Roster" }, { href: "/employer/payroll/timesheets", label: "Timesheets" }]} />
      <PageHeader title="Roster & coverage" description="Dated demand by workplace. When you confirm someone on a shift, their hours go straight into Payroll → Timesheets as approved — no re-keying or roster vs timesheet compare. Gaps are calculated by interval; costs stay synthetic in demo." />
      {ctx.can("roster:edit") ? (
        <Card className="mb-6"><CardHeader><CardTitle>Create shift</CardTitle></CardHeader><CardContent><CreateShiftForm workplaces={workplaces} /></CardContent></Card>
      ) : null}
      <Card className="mb-6"><CardHeader><CardTitle>Draft roster builder</CardTitle><p className="text-sm text-muted-foreground">Builds proposals from actual demand, availability, leave and employment conditions. Hard constraints are never relaxed; publication and confirmation stay separate decisions. Costs are not award-costed.</p></CardHeader><CardContent><RosterDraftPanel canEdit={ctx.can("roster:edit")} /></CardContent></Card>
      {!rows.length ? <EmptyState title="No shifts yet" description="Create a dated shift to see coverage gaps and internal options." /> : (
        <div className="space-y-4">
          {rows.map(({ shift, gaps, segments }) => {
            const options = internalOptions(state, shift);
            const shiftAssignments = (state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && a.status !== "declined" && a.status !== "withdrawn");
            return (
              <Card key={shift.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">{shift.roleTitle} · {shift.workplaceLabel} <Badge tone={shift.status === "published" ? "positive" : "neutral"}>{shift.status}</Badge>{gaps.length ? <Badge tone="danger">{gaps.reduce((a, g) => a + g.missing, 0)} gap segment{gaps.length > 1 ? "s" : ""}</Badge> : <Badge tone="positive">Fully covered</Badge>}</CardTitle>
                  <p className="text-sm text-muted-foreground">{fmt(shift.startsAt, shift.timezone)} – {fmt(shift.endsAt, shift.timezone)} ({shift.timezone}) · needs {shift.requiredHeadcount}</p>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ul className="space-y-1 text-sm">
                    {segments.map((s) => <li key={s.startsAt}>{fmt(s.startsAt, shift.timezone)} – {fmt(s.endsAt, shift.timezone)}: {s.assigned}/{s.required} assigned{s.missing ? ` — missing ${s.missing}` : ""}</li>)}
                  </ul>
                  {ctx.can("roster:edit") ? <ShiftActions shiftId={shift.id} status={shift.status} revision={shift.revision} /> : null}
                  {shiftAssignments.length ? (
                    <div>
                      <p className="mb-2 text-sm font-semibold">Cover pipeline (only confirmed cover reduces the gap)</p>
                      <ul className="space-y-1.5 text-sm">
                        {shiftAssignments.map((a) => {
                          const emp = (state.employees ?? []).find((e) => e.id === a.employeeId);
                          return (
                            <li key={a.id} className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{emp?.fullName ?? a.employeeId}</span>
                              <Badge tone={a.status === "confirmed" ? "positive" : "warning"}>{a.status}</Badge>
                              <span className="text-muted-foreground">{fmt(a.startsAt, shift.timezone)} – {fmt(a.endsAt, shift.timezone)}</span>
                              {ctx.can("roster:edit") && a.status === "accepted" ? <ConfirmAssignmentButton assignmentId={a.id} version={a.version} /> : null}
                              {a.status === "proposed" ? <span className="text-muted-foreground">waiting for the employee to respond</span> : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                  {gaps.length ? <CoverPlanPanel shiftId={shift.id} /> : null}
                  {gaps.length ? (
                    <div>
                      <p className="mb-2 text-sm font-semibold">Internal options (this shift only — no unrelated coworker details)</p>
                      <ul className="space-y-1.5 text-sm">
                        {options.map((o) => (
                          <li key={o.employeeId} className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{o.name}</span>
                            <Badge tone={o.status === "eligible_full" ? "positive" : o.status === "unavailable" ? "danger" : "warning"}>{o.status.replaceAll("_", " ")}</Badge>
                            <span className="text-muted-foreground">{o.reasons.join("; ")}{o.costCentsEstimate ? ` · est. $${(o.costCentsEstimate / 100).toFixed(2)} (synthetic rate, assumptions: base demo rate, no loadings)` : ""}</span>
                            {ctx.can("roster:edit") && o.status !== "unavailable" ? <AssignButton shiftId={shift.id} employeeId={o.employeeId} label="Propose cover" /> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
