import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ConfirmEmployment } from "@/components/employer/confirm-employment";
import { InstrumentConfirmationForm } from "@/components/workforce/instrument-confirmation-form";
import { TeamMemberShell } from "@/components/workforce/team-member-shell";
import { AvailabilityPanel, EmploymentPanel, FormsPanel, HistoryPanel, NotesPanel, PayslipsPanel, TimeOffPanel } from "@/components/workforce/team-member-panels";
import { employerNameMatches } from "@/lib/profile/passport";
import { resolveTeamDetailTab, visibleTeamDetailTabs, type TeamDetailTabId } from "@/lib/workforce/team-list";
import { getActivePayrollProvider } from "@/lib/payroll/provider";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { photoSrcByEmployee } from "@/server/queries/employee-photos";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { employeeInManageWorkspace } from "@/lib/workforce/manage-workspace";

export const metadata: Metadata = { title: "Team member · My Team" };

export default async function TeamMemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireEmployer("employees:view");
  const canViewPayroll = ctx.can("payroll:view") || ctx.can("payroll:manage_data");
  const canOffboard = ctx.can("employees:offboard");
  const { id } = await params;
  const { tab: tabParam } = await searchParams;
  const tab: TeamDetailTabId = resolveTeamDetailTab(tabParam);
  const allowed = visibleTeamDetailTabs(canViewPayroll);
  if (!allowed.some((t) => t.id === tab)) {
    redirect(`/employer/employees/${id}?tab=employment`);
  }

  const state = await payrollWorkspace(ctx.org, ctx.user);
  const employee = (state.employees ?? []).find((e) => e.id === id && e.orgId === ctx.org.id);
  if (!employee) notFound();
  const live = dataMode() === "supabase";
  if (live) {
    const { loadOrgWorkforce } = await import("@/server/queries/workplace");
    const workforce = await loadOrgWorkforce(ctx.org.id);
    state.shiftDemands = workforce.shiftDemands;
    state.shiftAssignments = workforce.shiftAssignments;
  }
  const manage = await loadManageWorkspace(ctx.org);
  if (!employeeInManageWorkspace(employee, manage.workplace?.id)) notFound();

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
  const slips = canViewPayroll
    ? (state.payslips ?? [])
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
        .sort((a, b) => b.payDate.localeCompare(a.payDate))
    : [];

  const timeline = [
    { id: "added", label: "Added to My Team", at: employee.createdAt, detail: employee.addedByName ? `Added by ${employee.addedByName}` : undefined },
    { id: "start", label: "Employment started", at: employee.startDate, detail: employee.roleTitle },
    ...(employee.endDate ? [{ id: "end", label: "Employment ended", at: employee.endDate, detail: employee.terminationReason?.replaceAll("_", " ") }] : []),
    ...(employee.lastLoginAt ? [{ id: "login", label: "Last login", at: employee.lastLoginAt }] : []),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const employmentType = employee.employmentTypes[0] ?? "casual";
  const passportCandidate = employee.candidateId
    ? live
      ? await getHiringRepo().getCandidate(employee.candidateId)
      : (state.candidates ?? []).find((candidate) => candidate.id === employee.candidateId)
    : undefined;
  const photos = await photoSrcByEmployee([employee]);
  const passportRoles =
    employee.status === "active" && passportCandidate
      ? passportCandidate.experience
          .filter((entry) => employerNameMatches(ctx.org.name, entry.employer))
          .map((entry) => ({
            id: entry.id,
            title: entry.title,
            employer: entry.employer,
          }))
      : [];

  const inv =
    (state.employmentInvitations ?? []).find((i) => i.employmentId === employee.id) ??
    (employee.sourceInvitationId ? (state.employmentInvitations ?? []).find((i) => i.id === employee.sourceInvitationId) : undefined);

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
        minWeeklyHours: employee.conditions?.contractedMinHoursPerWeek,
        pay: ctx.can("payroll:view")
          ? {
              hourlyRateCents: employee.hourlyRateCents,
              annualSalaryCents: employee.payArrangement === "salaried" && employee.salaryCentsWeekly ? employee.salaryCentsWeekly * 52 : undefined,
              canEdit: ctx.can("payroll:manage_data"),
            }
          : undefined,
        teamAccess: employee.teamAccess,
        userId: employee.userId,
        status: employee.status,
        photoUrl: photos[employee.id],
      }}
      workplaces={workplaces}
      roleOptions={[...new Set((state.employees ?? []).filter((e) => e.orgId === employee.orgId).map((e) => e.roleTitle?.trim()).filter(Boolean) as string[])].sort()}
      tab={tab}
      canViewPayroll={canViewPayroll}
      canOffboard={canOffboard}
      canActivate={ctx.can("employees:edit") || ctx.can("onboarding:review")}
      invitation={
        inv
          ? {
              id: inv.id,
              status: inv.status,
              roleTitle: inv.roleTitle,
              deliveryStatus: inv.deliveryStatus,
              deliveryError: inv.deliveryError,
              lastDeliveryAttemptAt: inv.lastDeliveryAttemptAt,
            }
          : null
      }
    >
      {tab === "employment" ? (
        <div className="space-y-4">
          <ConfirmEmployment candidateId={passportCandidate?.id ?? ""} roles={passportRoles} />
          <EmploymentPanel
            employmentType={employmentType}
            roleTitle={employee.roleTitle}
            startDate={employee.startDate}
            endDate={employee.endDate}
            maxWeeklyHours={employee.maxWeeklyHours}
            hourlyRateCents={canViewPayroll ? employee.hourlyRateCents : undefined}
            canViewPayroll={canViewPayroll}
          />
          <InstrumentConfirmationForm
            employeeId={employee.id}
            confirmation={employee.instrumentConfirmation}
            policy={canViewPayroll ? employee.contractPolicy : undefined}
            changes={canViewPayroll ? employee.classificationChanges : undefined}
            canEdit={ctx.can("roster:edit") || ctx.can("payroll:manage_data")}
            canEditPay={ctx.can("payroll:manage_data")}
          />
        </div>
      ) : null}
      {tab === "history" ? <HistoryPanel lastLoginAt={employee.lastLoginAt} assignments={assignments} events={timeline} /> : null}
      {tab === "time_off" ? <TimeOffPanel leave={employee.leave ?? []} /> : null}
      {tab === "notes" && canViewPayroll ? <NotesPanel notes={employee.payrollNotes ?? []} /> : null}
      {tab === "forms" ? <FormsPanel files={employee.payrollFiles ?? []} /> : null}
      {tab === "availability" ? (
        <AvailabilityPanel
          employeeId={employee.id}
          employeeName={employee.fullName}
          roleTitle={employee.roleTitle}
          workplaceName={ctx.org.name}
          availability={employee.availability}
          updatedAt={employee.availabilitySubmittedAt}
          pendingRequest={(state.availabilityRequests ?? []).some((request) => request.employmentId === employee.id && request.status === "pending")}
        />
      ) : null}
      {tab === "payslips" && canViewPayroll ? <PayslipsPanel slips={slips} /> : null}
    </TeamMemberShell>
  );
}
