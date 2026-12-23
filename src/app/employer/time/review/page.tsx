import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer } from "@/server/auth/session";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { weekMondayDate } from "@/lib/payroll/timesheet-week";
import type { Employee, Timesheet } from "@/lib/domain/workforce";
import type { MemberLocations } from "@/lib/domain/types";

export const metadata: Metadata = { title: "Time & attendance" };

export default async function TimeReviewPage() {
  const ctx = await requireEmployer();
  const canApprove = ctx.can("timesheets:approve");
  const canCreate = ctx.can("timesheets:create");
  if (!canApprove && !canCreate) {
    return <PageHeader title="Time & attendance" description="Your access does not include timesheets." />;
  }
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const workplaces = ctx.org.workplaces ?? [];
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { employeeInManageWorkspace } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  const inScope = (employee: Employee) =>
    employeeInLocation(employee, ctx.access.locations, workplaces) && employeeInManageWorkspace(employee, manage.workplace?.id);
  const visibleEmployees = workforce.employees.filter((employee) => inScope(employee));
  const visibleIds = new Set(visibleEmployees.map((employee) => employee.id));
  const mine = visibleEmployees.find((employee) => employee.userId === ctx.user.id);
  const rows = (
    canApprove
      ? workforce.timesheets.filter((timesheet) => timesheet.status === "submitted" && visibleIds.has(timesheet.employeeId))
      : workforce.timesheets.filter((timesheet) => mine && timesheet.employeeId === mine.id)
  );
  const names = new Map(visibleEmployees.map((employee) => [employee.id, employee.fullName]));
  const tz = ctx.org.settings.timezone || "Australia/Sydney";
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
              <Link className="font-medium text-primary hover:underline" href={timesheetHref(timesheet, tz)}>
                {names.get(timesheet.employeeId) ?? "Team member"}
              </Link>
              <span className="text-muted-foreground"> · {timesheetQueueLabel(timesheet.status)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function employeeInLocation(
  employee: Employee,
  locations: MemberLocations,
  workplaces: readonly { id: string; label: string }[],
): boolean {
  if (locations === "all") return true;
  const labels = employee.workplaceIds.map((id) => workplaces.find((workplace) => workplace.id === id)?.label ?? "");
  return labels.some((label) => locations.some((city) => label.toLowerCase().includes(city.trim().toLowerCase())));
}

function timesheetHref(timesheet: Timesheet, timeZone: string): string {
  const week = weekMondayDate(timesheet.startsAt, timesheet.timezone || timeZone);
  return `/employer/payroll/timesheets/${timesheet.employeeId}?week=${week}&timesheetId=${timesheet.id}&from=time`;
}

function timesheetQueueLabel(status: Timesheet["status"]): string {
  if (status === "submitted") return "Needs approval";
  if (status === "approved") return "Approved";
  if (status === "returned") return "Returned";
  if (status === "draft") return "Draft";
  return "Recorded";
}
