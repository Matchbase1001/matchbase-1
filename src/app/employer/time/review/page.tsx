import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer } from "@/server/auth/session";
import { loadOrgWorkforce } from "@/server/queries/workplace";

export const metadata: Metadata = { title: "Time & attendance" };

export default async function TimeReviewPage() {
  const ctx = await requireEmployer();
  const canApprove = ctx.can("timesheets:approve");
  const canCreate = ctx.can("timesheets:create");
  if (!canApprove && !canCreate) {
    return <PageHeader title="Time & attendance" description="Your access does not include timesheets." />;
  }
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const mine = workforce.employees.find((employee) => employee.userId === ctx.user.id);
  const rows = canApprove
    ? workforce.timesheets.filter((timesheet) => timesheet.status === "submitted")
    : workforce.timesheets.filter((timesheet) => mine && timesheet.employeeId === mine.id);
  const names = new Map(workforce.employees.map((employee) => [employee.id, employee.fullName]));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Time & attendance"
        description={
          canApprove
            ? "Timesheets waiting for approval. Payroll preparation uses these hours after they are approved."
            : "Timesheets for your employment. Approving them needs a separate permission."
        }
      />
      <p className="text-sm">
        <Link className="text-primary hover:underline" href="/employer/time">
          Back to Time & attendance
        </Link>
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{canApprove ? "Nothing is waiting for approval." : "You have no timesheets in this employment."}</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {rows.map((timesheet) => (
            <li key={timesheet.id}>
              <Link className="font-medium text-primary hover:underline" href={`/employer/payroll/timesheets/${timesheet.employeeId}`}>
                {names.get(timesheet.employeeId) ?? "Team member"}
              </Link>
              <span className="text-muted-foreground"> · {canApprove ? "Needs approval" : timesheet.status === "submitted" ? "Waiting for approval" : "Draft"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
