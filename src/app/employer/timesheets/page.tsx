import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { TimesheetEmployerActions, TimesheetForm } from "@/components/workforce/actions";

export const metadata: Metadata = { title: "Timesheets" };

export default async function TimesheetsPage() {
  const ctx = await requireEmployer("timesheets:approve");
  const state = wf(db());
  const rows = (state.timesheets ?? []).filter((t) => t.orgId === ctx.org.id);
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  return (
    <>
      <SectionSubnav label="Schedule views" items={[{ href: "/employer/roster", label: "Roster" }, { href: "/employer/timesheets", label: "Timesheets" }]} />
      <PageHeader title="Timesheets" description="Actual work, not roster estimates. You cannot approve a timesheet you submitted. Corrections after finalisation become adjustments, never rewritten history." />
      <Card className="mb-6"><CardHeader><CardTitle>Record timesheet for an employee</CardTitle></CardHeader><CardContent>
        {employees.map((e) => <div key={e.id} className="mb-4"><p className="mb-1 text-sm font-medium">{e.fullName}</p><TimesheetForm employeeId={e.id} /></div>)}
      </CardContent></Card>
      {!rows.length ? <EmptyState title="No timesheets yet" description="Submitted timesheets will appear here for approval." /> : (
        <div className="space-y-3">
          {rows.map((t) => (
            <Card key={t.id}><CardContent className="flex flex-wrap items-center gap-2 pt-4 text-sm">
              <span className="font-medium">{employees.find((e) => e.id === t.employeeId)?.fullName ?? t.employeeId}</span>
              <span>{new Date(t.startsAt).toLocaleString("en-AU")} – {new Date(t.endsAt).toLocaleString("en-AU")}</span>
              <Badge tone={t.status === "approved" ? "positive" : t.status === "returned" ? "danger" : "warning"}>{t.status}</Badge>
              {t.consumedByPayRunId ? <Badge> in pay run</Badge> : null}
              {t.returnReason ? <span className="text-muted-foreground">{t.returnReason}</span> : null}
              <TimesheetEmployerActions timesheetId={t.id} status={t.status} />
            </CardContent></Card>
          ))}
        </div>
      )}
    </>
  );
}
