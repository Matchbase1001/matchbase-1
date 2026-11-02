import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamMemberShell } from "@/components/workforce/team-member-shell";
import {
  ActivityPanel,
  EmploymentPanel,
  FormsPanel,
  NotesPanel,
  PayslipsPanel,
  TimelinePanel,
  TimeOffPanel,
} from "@/components/workforce/team-member-panels";
import { isTeamDetailTabId, type TeamDetailTabId } from "@/lib/workforce/team-list";
import { getActivePayrollProvider } from "@/lib/payroll/provider";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "Team member · My Team" };

export default async function TeamMemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requireEmployer("employees:view");
  const { id } = await params;
  const { tab: tabParam } = await searchParams;
  const tab: TeamDetailTabId = isTeamDetailTabId(tabParam) ? tabParam : "employment";

  const state = wf(db());
  const employee = (state.employees ?? []).find((e) => e.id === id && e.orgId === ctx.org.id);
  if (!employee) notFound();

  const workplaces = ctx.org.workplaces?.length ? ctx.org.workplaces : [{ id: "wp_main", label: ctx.org.headquarters || ctx.org.name }];

  const shiftsById = new Map((state.shiftDemands ?? []).map((s) => [s.id, s]));
  const assignments = (state.shiftAssignments ?? [])
    .filter((a) => a.employeeId === employee.id && a.orgId === ctx.org.id)
    .map((a) => {
      const shift = shiftsById.get(a.shiftId);
      return {
        id: a.id,
        shiftId: a.shiftId,
        shiftLabel: shift?.roleTitle ?? "Shift",
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        status: a.status,
      };
    })
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .slice(0, 12);

  const runsById = new Map((state.payRuns ?? []).map((r) => [r.id, r]));
  const provider = getActivePayrollProvider();
  const slips = (state.payslips ?? [])
    .filter((p) => p.orgId === ctx.org.id && p.employeeId === employee.id)
    .map((p) => {
      const run = runsById.get(p.payRunId);
      return {
        id: p.id,
        payDate: run?.payDate ?? p.createdAt,
        netCents: p.netCents,
        status: provider.moneyLabel("payslip_finalised"),
      };
    })
    .sort((a, b) => b.payDate.localeCompare(a.payDate));

  const timeline = [
    { id: "added", label: "Added to My Team", at: employee.createdAt, detail: employee.addedByName ? `Added by ${employee.addedByName}` : undefined },
    { id: "start", label: "Employment started", at: employee.startDate, detail: employee.roleTitle },
    ...(employee.endDate
      ? [{ id: "end", label: "Employment ended", at: employee.endDate, detail: employee.terminationReason?.replaceAll("_", " ") }]
      : []),
    ...(employee.lastLoginAt ? [{ id: "login", label: "Last login", at: employee.lastLoginAt }] : []),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const employmentType = employee.employmentTypes[0] ?? "casual";

  return (
    <TeamMemberShell
      employee={{
        id: employee.id,
        fullName: employee.fullName,
        email: employee.email,
        mobile: employee.mobile,
        roleTitle: employee.roleTitle,
        workplaceIds: employee.workplaceIds,
        employmentTypes: employee.employmentTypes,
        maxWeeklyHours: employee.maxWeeklyHours,
        teamAccess: employee.teamAccess,
        userId: employee.userId,
        status: employee.status,
      }}
      workplaces={workplaces}
      tab={tab}
    >
      {tab === "employment" ? (
        <EmploymentPanel
          employmentType={employmentType}
          roleTitle={employee.roleTitle}
          startDate={employee.startDate}
          endDate={employee.endDate}
          maxWeeklyHours={employee.maxWeeklyHours}
          hourlyRateCents={employee.hourlyRateCents}
        />
      ) : null}
      {tab === "activity" ? <ActivityPanel lastLoginAt={employee.lastLoginAt} assignments={assignments} /> : null}
      {tab === "time_off" ? <TimeOffPanel leave={employee.leave ?? []} /> : null}
      {tab === "notes" ? <NotesPanel notes={employee.payrollNotes ?? []} /> : null}
      {tab === "forms" ? <FormsPanel files={employee.payrollFiles ?? []} /> : null}
      {tab === "timeline" ? <TimelinePanel events={timeline} /> : null}
      {tab === "payslips" ? <PayslipsPanel slips={slips} /> : null}
    </TeamMemberShell>
  );
}
