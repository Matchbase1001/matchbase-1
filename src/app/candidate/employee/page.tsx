import type { Metadata } from "next";
import { breakTotals, formatBreakTotals, hoursLabel } from "@/lib/workforce/break-totals";
import { mondayOf, weeksOfHours } from "@/lib/workforce/my-hours";
import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowLeft, ArrowRight, Banknote, CalendarClock, ClipboardList, Clock, MapPin, MessageSquare, Settings, UserRound } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { BrandHero, HeroChip, HeroLink } from "@/components/ui/hero";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SurfaceSection, WorkspaceLink } from "@/components/shell/app-page";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { chooseWorkplace, isLiveWorkplace, workplaceAvailabilityReady, ACTIVE_WORKPLACE_COOKIE } from "@/lib/workforce/workplace-selection";
import { loadSupabaseCandidate } from "@/server/auth/supabase-context";
import { dataMode, getHiringRepo, getWorkforceRepo } from "@/server/db";
import { loadLivePayrollState } from "@/server/payroll/live-workspace";
import { isBetaMode } from "@/server/beta/mode";
import { db } from "@/server/demo/store";
import { listEmploymentsForUser, loadOrganisationBrief, loadOrgWorkforce, type OrganisationBrief } from "@/server/queries/workplace";
import { employeeTodayTasks } from "@/server/services/today";
import { AssignmentRespondButtons, ExtraHoursButtons, LeaveEmployeeActions, LeaveForm, OfferRespondButtons, SignContractForm, TaskSubmitButton, TimesheetForm } from "@/components/workforce/actions";
import { workplaceIndustryForOrg } from "@/lib/workforce/award-breaks";
import { ScheduleRequestSwapButton, ScheduleSwapRespondButtons, ScheduleSwapWithdrawButton } from "@/components/workforce/schedule-request-swap-button";
import { RequestTrackerList } from "@/components/workforce/request-tracker-list";
import { assembleRequestTracker, presentExtraHoursRequest, presentLeaveRequest, presentSwapRequest } from "@/lib/workforce/request-tracker";
import { WorkplaceAvailabilitySetup } from "@/components/workforce/workplace-availability-setup";
import { UnavailableDatesEditor } from "@/components/workforce/unavailable-dates-editor";
import { CancelMyShiftButton, PickupShiftsList } from "@/components/workforce/shift-cancel-pickup";
import { listPickupShifts } from "@/server/actions/workforce";
import { shiftRulesOf } from "@/lib/workforce/auto-roster";
import { WorkplaceChooser, WorkplaceSwitcher, type WorkplaceCard } from "@/components/workforce/workplace-chooser";
import { TeamSection } from "@/components/workforce/team-section";
import { RecordEnquiryCard, RecordEnquiryUnavailable } from "@/components/workforce/record-enquiry-card";
import { gapQueue, internalOptions, wf } from "@/server/services/workforce";
import { schedulePeriodPreview } from "@/lib/payroll/settings-defaults";
import { employmentStatusLabel, formatEmploymentPickerLabel, isFormerEmployment, isGettingStartedEmployment, isOnApprovedLeave, myJobLifecycleCopy } from "@/lib/workforce/employment-lifecycle";
import { deriveAttendanceState, employeeRequiresClocking } from "@/lib/workforce/attendance";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { activityDayKey, calendarDayLabel, openAttendanceAssignmentId, SHIFT_CLOCK_LEAD_MS } from "@/lib/workforce/shift-clock-window";
import { AttendanceClockPanel } from "@/components/workforce/attendance-clock-panel";
import { fencesForEmployee } from "@/lib/workforce/geofence";
import { ENQUIRY_ABOUT_LABEL } from "@/lib/workforce/record-enquiry";
import { questionRecordHref } from "@/lib/workforce/workplace-hrefs";
import { loadAuthorisedRecordEnquiry } from "@/server/queries/record-enquiry";
import { cn } from "@/lib/utils";
import { leaveBalanceView } from "@/lib/workforce/leave-balance";
import type { Candidate } from "@/lib/domain/types";
import type {
  AttendanceCorrection,
  AttendanceEvent,
  Contract,
  Employee,
  ExtraHoursRequest,
  Offer,
  OnboardingTask,
  PayRun,
  PaySchedule,
  PayrollProfile,
  Payslip,
  ShiftAssignment,
  ShiftDemand,
  ShiftSwapRequest,
  Timesheet,
} from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";

export const metadata: Metadata = { title: "My Job" };

const VIEWS = [
  { id: "overview", label: "Home" },
  { id: "schedule", label: "Schedule" },
  { id: "pickup", label: "Pick up shifts" },
  { id: "pay", label: "Pay" },
  { id: "more", label: "More" },
  { id: "time", label: "Time" },
  { id: "timesheets", label: "Timesheets" },
  { id: "requests", label: "Requests" },
  { id: "team", label: "Team & Messages" },
  { id: "availability", label: "Availability" },
  { id: "employment", label: "Employment" },
] as const;
type WorkView = (typeof VIEWS)[number]["id"];

const fmtShift = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-AU", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

const fmtTime = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-AU", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

function payPeriodLine(args: {
  scheduleLabel?: string;
  preview?: { payPeriod: string; nextPayPeriod: string; nextPaymentDate: string };
  openRun?: { periodStartsAt: string; periodEndsAt: string; status: string } | null;
  slipsCount: number;
}): string {
  if (args.openRun) {
    return `Pay period ${args.openRun.periodStartsAt.slice(0, 10)} – ${args.openRun.periodEndsAt.slice(0, 10)} · ${args.openRun.status.replaceAll("_", " ")}`;
  }
  if (args.preview && args.preview.nextPayPeriod !== "—") {
    return `Next ${args.preview.payPeriod.toLowerCase()} period ${args.preview.nextPayPeriod} · pay ${args.preview.nextPaymentDate}`;
  }
  if (args.slipsCount) return `${args.slipsCount} payslip${args.slipsCount === 1 ? "" : "s"} on file (synthetic estimates)`;
  return "No open pay period yet — approved hours appear here after your employer prepares pay.";
}

export default async function CandidateEmployeePage({
  searchParams,
}: {
  searchParams: Promise<{
    employment?: string;
    view?: string;
    shiftId?: string;
    assignmentId?: string;
    timesheetId?: string;
    conversationId?: string;
    highlight?: string;
    about?: string;
    aboutId?: string;
    day?: string;
  }>;
}) {
  // Work portal access comes from an EMPLOYMENT record. An applicant/candidate
  // record is not required (imported employees, direct hires); application
  // identity stays separate and only unlocks the offer/contract sections.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const mode = dataMode();
  const beta = await isBetaMode();
  const sp = await searchParams;
  const rememberedWorkplace = (await cookies()).get(ACTIVE_WORKPLACE_COOKIE)?.value;
  const { employment: requested, view: viewParam, shiftId, assignmentId, timesheetId, conversationId, highlight, about: aboutParam, aboutId: aboutIdParam, day: dayParam } = sp;
  // highlight may be a swap id when deep-linked from notifications
  const LEGACY: Record<string, WorkView> = { documents: "employment" };
  const view: WorkView = VIEWS.some((v) => v.id === viewParam) ? (viewParam as WorkView) : (LEGACY[viewParam ?? ""] ?? "overview");

  // Demo keeps the full org graph. Supabase loads employments + workforce via
  // repo helpers and leaves messaging/hiring/pay-run adapters empty (no db()).
  let candidate: Candidate | undefined;
  let offers: Offer[] = [];
  let contracts: Contract[] = [];
  let employments: Employee[] = [];
  let employee: Employee | null = null;
  let tasks: OnboardingTask[] = [];
  let slips: Payslip[] = [];
  let assignments: ShiftAssignment[] = [];
  let ownTimesheets: Timesheet[] = [];
  let demandById = new Map<string, ShiftDemand>();
  let attendanceEvents: AttendanceEvent[] = [];
  let attendanceCorrections: AttendanceCorrection[] = [];
  let payrollProfile: PayrollProfile | undefined;
  let orgBrief: OrganisationBrief | null = null;
  let schedule: PaySchedule | undefined;
  let orgRuns: PayRun[] = [];
  let orgEmployees: Employee[] = [];
  let extraHoursRequests: ExtraHoursRequest[] = [];
  let shiftSwapRequests: ShiftSwapRequest[] = [];
  let demoState: DemoState | null = null;
  let managerContact: { name: string; detail: string } | null = null;
  const orgNamesById = new Map<string, string>();

  if (mode === "demo") {
    const state = wf(db());
    demoState = state;
    candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
    const apps = candidate ? state.applications.filter((a) => a.candidateId === candidate!.id) : [];
    const appIds = new Set(apps.map((a) => a.id));
    offers = (state.offers ?? []).filter((o) => appIds.has(o.applicationId));
    contracts = (state.contracts ?? []).filter((c) => offers.some((o) => o.id === c.offerId));
    employments = await listEmploymentsForUser(user.id, { candidateId: candidate?.id });
    employee = chooseWorkplace(employments, requested, rememberedWorkplace).employee;
    if (employee) {
      tasks = (state.onboardingTasks ?? []).filter((t) => t.employeeId === employee!.id);
      slips = (state.payslips ?? []).filter((p) => p.employeeId === employee!.id);
      assignments = (state.shiftAssignments ?? []).filter((a) => a.employeeId === employee!.id);
      ownTimesheets = (state.timesheets ?? []).filter((t) => t.employeeId === employee!.id).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
      demandById = new Map((state.shiftDemands ?? []).filter((d) => d.orgId === employee!.orgId).map((d) => [d.id, d]));
      attendanceEvents = (state.attendanceEvents ?? []).filter((e) => e.employeeId === employee!.id && e.orgId === employee!.orgId).sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
      attendanceCorrections = (state.attendanceCorrections ?? []).filter((c) => c.employeeId === employee!.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      payrollProfile = (state.payrollProfiles ?? []).find((p) => p.employeeId === employee!.id);
      schedule = (state.paySchedules ?? []).find((s) => s.orgId === employee!.orgId);
      orgRuns = (state.payRuns ?? []).filter((r) => r.orgId === employee!.orgId);
      orgEmployees = (state.employees ?? []).filter((e) => e.orgId === employee!.orgId);
      extraHoursRequests = (state.extraHoursRequests ?? []).filter((r) => r.employeeId === employee!.id);
      shiftSwapRequests = (state.shiftSwapRequests ?? []).filter(
        (r) => r.orgId === employee!.orgId && (r.fromEmployeeId === employee!.id || r.toEmployeeId === employee!.id) && (r.status === "requested" || r.status === "accepted"),
      );
      orgBrief = await loadOrganisationBrief(employee.orgId);
      for (const org of state.organisations) orgNamesById.set(org.id, org.name);

      const employmentLivePreview = !isFormerEmployment(employee.status);
      if (employmentLivePreview) {
        const teamAdmin = orgEmployees.find(
          (e) => e.id !== employee!.id && e.teamAccess === "admin" && e.status !== "ended" && e.status !== "inactive" && e.workplaceIds.some((w) => employee!.workplaceIds.includes(w)),
        );
        if (teamAdmin) {
          managerContact = { name: teamAdmin.fullName, detail: teamAdmin.email || teamAdmin.roleTitle };
        } else {
          const member = (state.members ?? [])
            .filter((m) => m.orgId === employee!.orgId)
            .map((m) => {
              const set = (state.permissionSets ?? []).find((p) => p.id === m.permissionSetId);
              const u = state.users.find((x) => x.id === m.userId);
              return { m, set, u };
            })
            .find((x) => x.m.role === "owner" || x.set?.builtIn === "workplace_manager" || x.set?.builtIn === "full_access");
          if (member?.u) {
            managerContact = {
              name: member.u.name,
              detail: member.m.title || member.u.email || "Workplace contact",
            };
          }
        }
      }
    }
    for (const e of employments) {
      if (!orgNamesById.has(e.orgId)) {
        const org = state.organisations.find((o) => o.id === e.orgId);
        if (org) orgNamesById.set(e.orgId, org.name);
      }
    }
  } else {
    candidate = user.candidateId ? ((await loadSupabaseCandidate(user.id, user.candidateId)) ?? undefined) : undefined;
    employments = await listEmploymentsForUser(user.id, { candidateId: user.candidateId });
    employee = chooseWorkplace(employments, requested, rememberedWorkplace).employee;
    if (employee) {
      const workforce = await loadOrgWorkforce(employee.orgId);
      orgEmployees = workforce.employees;
      assignments = workforce.shiftAssignments.filter((a) => a.employeeId === employee!.id);
      ownTimesheets = workforce.timesheets.filter((t) => t.employeeId === employee!.id).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
      demandById = new Map(workforce.shiftDemands.map((d) => [d.id, d]));
      attendanceEvents = workforce.attendanceEvents.filter((e) => e.employeeId === employee!.id).sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
      attendanceCorrections = workforce.attendanceCorrections.filter((c) => c.employeeId === employee!.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      orgBrief = await loadOrganisationBrief(employee.orgId);
      if (orgBrief) orgNamesById.set(orgBrief.id, orgBrief.name);
      extraHoursRequests = workforce.extraHoursRequests.filter((r) => r.employeeId === employee!.id);
      shiftSwapRequests = workforce.shiftSwapRequests.filter(
        (r) =>
          r.fromEmployeeId === employee!.id ||
          r.toEmployeeId === employee!.id,
      );
      const payroll = await loadLivePayrollState([employee.orgId], user);
      tasks = (payroll.onboardingTasks ?? []).filter((t) => t.employeeId === employee!.id);
      slips = (payroll.payslips ?? []).filter((p) => p.employeeId === employee!.id);
      payrollProfile = (payroll.payrollProfiles ?? []).find((p) => p.employeeId === employee!.id && p.orgId === employee!.orgId);
      schedule = payrollProfile?.payScheduleId ? (payroll.paySchedules ?? []).find((s) => s.id === payrollProfile!.payScheduleId) : (payroll.paySchedules ?? []).find((s) => s.orgId === employee!.orgId);
      orgRuns = (payroll.payRuns ?? []).filter((r) => r.orgId === employee!.orgId);
      const repo = getWorkforceRepo();
      tasks = tasks.length ? tasks : await repo.listOnboardingTasks(employee.orgId, { employeeId: employee.id });
      payrollProfile = payrollProfile ?? (await repo.getPayrollProfile(employee.orgId, employee.id)) ?? undefined;
      if (candidate) {
        const apps = await getHiringRepo().listApplications(employee.orgId, { candidateId: candidate.id });
        const appIds = new Set(apps.map((a) => a.id));
        offers = (await repo.listOffers(employee.orgId)).filter((o) => appIds.has(o.applicationId));
        contracts = (await repo.listContracts(employee.orgId)).filter((c) => offers.some((o) => o.id === c.offerId));
      }
    }
    for (const e of employments) {
      if (!orgNamesById.has(e.orgId)) {
        const brief = await loadOrganisationBrief(e.orgId);
        if (brief) {
          orgNamesById.set(brief.id, brief.name);
          if (!orgBrief) orgBrief = brief;
        }
      }
    }
  }

  const employmentEnded = !!employee && isFormerEmployment(employee.status);
  const employmentLive = !!employee && !employmentEnded;
  const nowMs = Date.now();
  const pickupResult = view === "pickup" && employee ? await listPickupShifts() : null;
  const pickup = pickupResult?.ok ? pickupResult.data : undefined;
  const upcoming = assignments.filter((a) => a.status !== "declined" && new Date(a.endsAt).getTime() > nowMs).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const nextConfirmed = upcoming.find((a) => a.status === "confirmed") ?? upcoming.find((a) => a.status === "accepted" || a.status === "proposed");
  const nextShift = nextConfirmed;
  const nextDemand = nextShift ? demandById.get(nextShift.shiftId) : undefined;
  const employeeWorkplace = employee
    ? orgBrief?.workplaces.find((workplace) => employee.workplaceIds.includes(workplace.id))
    : undefined;
  const shiftTz = nextDemand?.timezone ?? employeeWorkplace?.timezone ?? orgBrief?.settings.timezone ?? "Australia/Sydney";
  const orgName = employee ? (orgNamesById.get(employee.orgId) ?? orgBrief?.name ?? "Employer") : "";
  const workplaceName = employeeWorkplace?.label ?? orgName;
  const empQuery = employee ? `employment=${employee.id}&` : "";
  const onboardingOpen = tasks.filter((t) => t.status === "not_started" || t.status === "needs_changes");
  const gettingStarted = !!employee && isGettingStartedEmployment(employee.status);
  const onLeave = !!employee && employmentLive && isOnApprovedLeave(employee.leave);
  const lifecycle = employee
    ? myJobLifecycleCopy({
        employee,
        orgName,
        openOnboardingTasks: onboardingOpen.length,
        nextShiftLabel: nextShift ? fmtShift(nextShift.startsAt, shiftTz) : null,
        nextShiftDetail: nextShift && nextDemand ? `${fmtTime(nextShift.startsAt, shiftTz)} – ${fmtTime(nextShift.endsAt, shiftTz)} · ${nextDemand.workplaceLabel} · ${nextShift.status}` : null,
      })
    : null;
  const pendingLeave = employee ? employee.leave.filter((l) => l.status === "pending").length : 0;
  const pendingExtra = extraHoursRequests.filter((r) => r.status === "pending").length;
  const attentionTasks = employee && demoState ? employeeTodayTasks(demoState, employee).filter((t) => t.kind === "shift_proposal") : [];
  const requestAttention = pendingLeave + pendingExtra + attentionTasks.length;

  const clockFence = employee ? fencesForEmployee(orgBrief?.workplaces ?? [], employee.workplaceIds ?? [])[0] : undefined;
  const clockInArea = clockFence ? { label: clockFence.label, radiusM: clockFence.radiusM } : undefined;
  const requiresClocking = employee
    ? employeeRequiresClocking({ employmentTypes: employee.employmentTypes, classification: payrollProfile?.classification }, { requireClocking: orgBrief?.settings.requireClocking })
    : false;
  const attendanceState = deriveAttendanceState(attendanceEvents);
  const clockWorkplaceId = nextDemand?.workplaceId ?? (nextShift ? demandById.get(nextShift.shiftId)?.workplaceId : undefined) ?? employee?.workplaceIds[0];
  const clockTz =
    nextDemand?.timezone ??
    (nextShift ? demandById.get(nextShift.shiftId)?.timezone : undefined) ??
    employeeWorkplace?.timezone ??
    orgBrief?.settings.timezone ??
    "Australia/Sydney";
  const rosteredUpcoming = assignments
    .filter((a) => (a.status === "confirmed" || a.status === "accepted") && new Date(a.endsAt).getTime() > nowMs)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const nextRostered = rosteredUpcoming[0];
  const inAttendanceSession = attendanceState === "clocked_in" || attendanceState === "on_break";
  const sessionShiftId = inAttendanceSession ? openAttendanceAssignmentId(attendanceEvents) : undefined;
  const sessionShift = sessionShiftId ? assignments.find((a) => a.id === sessionShiftId) : undefined;
  const windowShift = rosteredUpcoming.find((a) => {
    const start = Date.parse(a.startsAt);
    const end = Date.parse(a.endsAt);
    return nowMs + SHIFT_CLOCK_LEAD_MS >= start && nowMs <= end;
  });
  const attachShift = inAttendanceSession ? (sessionShift ?? windowShift) : windowShift;
  const currentActivityDay = attachShift ? zonedParts(attachShift.startsAt, clockTz).date : null;
  const activityByDay = new Map<string, AttendanceEvent[]>();
  for (const event of attendanceEvents) {
    const key = activityDayKey(event, assignments, clockTz);
    const list = activityByDay.get(key) ?? [];
    list.push(event);
    activityByDay.set(key, list);
  }
  const pastActivityDays = [...activityByDay.keys()].filter((day) => day !== currentActivityDay).sort((a, b) => b.localeCompare(a));
  const selectedActivityDay = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : undefined;
  const timeHref = `/candidate/employee?${empQuery}view=time`;

  const employeeId = employee?.id;
  const openRun =
    (employeeId ? orgRuns.find((r) => ["draft", "calculated", "approved", "needs_recalculation"].includes(r.status) && r.linesByEmployee.some((l) => l.employeeId === employeeId)) : undefined) ??
    orgRuns.find((r) => ["draft", "calculated", "approved", "needs_recalculation"].includes(r.status)) ??
    null;
  const payPreview = schedule ? schedulePeriodPreview(schedule, orgRuns) : undefined;
  const payLine = payPeriodLine({
    scheduleLabel: schedule?.label,
    preview: payPreview,
    openRun,
    slipsCount: slips.length,
  });

  const wantsEnquiry = !!(aboutParam && aboutIdParam);
  const enquiry =
    wantsEnquiry && employee
      ? await loadAuthorisedRecordEnquiry({
          actorUserId: user.id,
          side: "employee",
          orgId: employee.orgId,
          permissions: [],
          isOrgMember: false,
          about: aboutParam,
          aboutId: aboutIdParam,
          employmentId: employee.id,
        })
      : null;

  const selection = chooseWorkplace(employments, requested, rememberedWorkplace);
  const liveCards: WorkplaceCard[] = selection.live.map((item) => {
    const org = demoState?.organisations.find((entry) => entry.id === item.orgId);
    const location =
      org?.workplaces?.find((workplace) => item.workplaceIds.includes(workplace.id))?.label ??
      orgBrief?.workplaces.find((workplace) => item.workplaceIds.includes(workplace.id))?.label;
    return {
      employmentId: item.id,
      orgName: orgNamesById.get(item.orgId) ?? "Employer",
      roleTitle: item.roleTitle,
      location,
      statusLabel: item.status === "active" ? "Active employment" : employmentStatusLabel(item.status),
    };
  });
  if (selection.needsChoice) return <WorkplaceChooser workplaces={liveCards} />;

  // Staff at a venue with a clock-in area (event crews) clock in from day one; weekly
  // availability stays optional for them under Schedule.
  const mustSetup = !!employee && isLiveWorkplace(employee.status) && !workplaceAvailabilityReady(employee) && !clockInArea;
  const copySources = employments
    .filter((item) => item.id !== employee?.id && item.availability && isLiveWorkplace(item.status))
    .map((item) => ({
      employmentId: item.id,
      label: `${
        orgBrief?.workplaces.find((workplace) => item.workplaceIds.includes(workplace.id))?.label ??
        orgNamesById.get(item.orgId) ??
        "Workplace"
      } · ${item.roleTitle}`,
      availability: item.availability!,
    }));
  if (mustSetup && employee) {
    return (
      <>
        <WorkplaceSwitcher currentId={employee.id} workplaces={liveCards} />
        <WorkplaceAvailabilitySetup
          employmentId={employee.id}
          orgName={workplaceName}
          roleTitle={employee.roleTitle}
          required
          hiring={candidate?.availability}
          otherWorkplaces={copySources}
          requested={Boolean(demoState?.availabilityRequests?.some((request) => request.employmentId === employee.id && request.status === "pending"))}
        />
      </>
    );
  }

  return (
    <>
      {employee ? <WorkplaceSwitcher currentId={employee.id} workplaces={liveCards} /> : null}
      <PageHeader
        eyebrow="My Job"
        title={employee && lifecycle ? lifecycle.title : "Your workplace"}
        description={employee && lifecycle ? lifecycle.description : "Your workplace opens when you accept a company invitation."}
      />
      {!offers.length && !employee ? (
        <div className="space-y-3">
          <EmptyState
            title="My Job unlocks when you accept an invitation"
            description="When an employer invites you to join their company and you accept, your workplace — schedule, pay, team messages and employment details — appears here. Applying for jobs never creates employment on its own."
          />
          <p className="text-sm">
            <Link href="/candidate/invitations" className="font-medium text-primary hover:underline">
              Check your invitations
            </Link>{" "}
            ·{" "}
            <Link href="/candidate/jobs" className="font-medium text-primary hover:underline">
              Keep searching jobs
            </Link>
          </p>
        </div>
      ) : null}
      {employments.length > 1 ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Your employers</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {employments.map((e) => {
                const name = orgNamesById.get(e.orgId) ?? "Employer";
                const place =
                  orgBrief?.workplaces.find((workplace) => e.workplaceIds.includes(workplace.id))?.label ??
                  demoState?.organisations
                    .find((org) => org.id === e.orgId)
                    ?.workplaces?.find((workplace) => e.workplaceIds.includes(workplace.id))?.label;
                return (
                  <li key={e.id}>
                    <a className="underline" href={`/candidate/employee?employment=${e.id}&view=${view}`}>
                      {formatEmploymentPickerLabel({
                        roleTitle: e.roleTitle,
                        orgName: place ? `${place} · ${name}` : name,
                        status: e.status,
                        startDate: e.startDate,
                        endDate: e.endDate,
                      })}
                    </a>
                    {employee?.id === e.id ? " (selected)" : ""}
                  </li>
                );
              })}
            </ul>
            {!employee ? <p className="mt-2 text-sm text-muted-foreground">Choose which employment to view — shifts, time and pay are kept separate per employer.</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {employmentEnded ? (
        <div className="mb-4 rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm">
          Employment ended{employee?.endDate ? ` on ${employee.endDate.slice(0, 10)}` : ""}. Historical pay and documents stay available; team chat, clock-in, and new shift actions are closed.
        </div>
      ) : null}
      {onLeave && !employmentEnded ? (
        <div className="mb-4 rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm">
          You&apos;re on approved leave. When you&apos;re back, your next rostered shift will show under Schedule.
        </div>
      ) : null}

      {view === "overview" ? (
        <>
          {offers
            .filter((o) => o.status === "issued")
            .map((o) => (
              <Card key={o.id} className="mb-4">
                <CardHeader>
                  <CardTitle className="flex flex-wrap gap-2">
                    {o.roleTitle}{" "}
                    <Badge>
                      {o.status} · revision {o.revision}
                    </Badge>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    {o.workplaceLabel} · {o.employmentTypes.join(", ")} · starts {o.startDate} · {o.hoursPerWeek} hrs/week
                    {o.payRateCents ? ` · $${(o.payRateCents / 100).toFixed(2)}/hr (synthetic)` : ""} · expires {o.expiresAt.slice(0, 10)}
                  </p>
                </CardHeader>
                <CardContent>
                  <OfferRespondButtons offerId={o.id} revision={o.revision} />
                </CardContent>
              </Card>
            ))}
          {employee ? (
            <div className="space-y-3">
              {!lifecycle?.former && !onLeave && nextShift && nextDemand ? (
                <BrandHero className="mb-3">
                  <HeroChip dot={shiftHasStarted(nextShift.startsAt) ? "amber" : undefined}>{startsInLabel(nextShift.startsAt)}</HeroChip>
                  <p className="mt-4 text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
                    {fmtTime(nextShift.startsAt, shiftTz)} – {fmtTime(nextShift.endsAt, shiftTz)}
                  </p>
                  <p className="mt-2 text-base font-semibold">
                    {new Date(nextShift.startsAt).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: shiftTz })} · {nextDemand.workplaceLabel}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-[#bfd3f7]">
                    <MapPin className="size-3.5" aria-hidden />
                    {nextDemand.roleTitle} · {shiftTz.replace(/_/g, " ")} · {nextShift.status}
                  </p>
                  {employmentLive ? (
                    <div className="mt-6 flex flex-wrap gap-2">
                      {shiftIsSoon(nextShift.startsAt) ? (
                        <HeroLink href="#clock" solid>
                          Clock in
                        </HeroLink>
                      ) : null}
                      <HeroLink href={`/candidate/employee?${empQuery}view=schedule`} solid={!shiftIsSoon(nextShift.startsAt)}>
                        Open schedule
                      </HeroLink>
                    </div>
                  ) : null}
                </BrandHero>
              ) : (
                <SurfaceSection
                title={lifecycle?.former ? "Employment ended" : onLeave ? "On leave" : gettingStarted ? "Getting started" : "Next shift"}
                description={lifecycle?.former ? "Historical roster only — new shift actions are closed." : onLeave ? "Approved leave is in effect." : undefined}
              >
                {lifecycle?.former ? (
                  <p className="text-sm text-muted-foreground">{lifecycle.heroDetail}</p>
                ) : onLeave ? (
                  <p className="text-sm text-muted-foreground">{lifecycle?.heroDetail}</p>
                ) : nextShift && nextDemand ? (
                  <div className="space-y-1.5">
                    <p className="text-lg font-semibold tracking-tight text-navy">{fmtShift(nextShift.startsAt, shiftTz)}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      <span>
                        {fmtTime(nextShift.startsAt, shiftTz)} – {fmtTime(nextShift.endsAt, shiftTz)}
                      </span>
                      <span aria-hidden>·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3.5" aria-hidden />
                        {nextDemand.workplaceLabel}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{shiftTz.replace(/_/g, " ")}</span>
                      <span aria-hidden>·</span>
                      <Badge tone="outline">{nextShift.status}</Badge>
                    </p>
                    {employmentLive ? (
                      <p className="pt-2">
                        <Link href={`/candidate/employee?${empQuery}view=schedule`} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                          Open schedule <ArrowRight className="size-3.5" aria-hidden />
                        </Link>
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {gettingStarted ? (lifecycle?.heroDetail ?? "Finish setup before your first shift.") : "No confirmed shift yet. When your manager confirms one, it lands here."}
                  </p>
                )}
              </SurfaceSection>
              )}

              {managerContact ? (
                <SurfaceSection title="Manager">
                  <p className="flex items-start gap-3 text-sm">
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <UserRound className="size-4" aria-hidden />
                    </span>
                    <span>
                      <span className="block font-medium text-foreground">{managerContact.name}</span>
                      <span className="block text-muted-foreground">{managerContact.detail}</span>
                    </span>
                  </p>
                </SurfaceSection>
              ) : null}

              {employmentLive ? (
                <SurfaceSection
                  id="clock"
                  title="Clock & breaks"
                  description={
                    requiresClocking
                      ? `Status: ${attendanceState.replaceAll("_", " ")}. Planned shifts are not worked time until punched and approved.`
                      : "Optional for this employment type — not required for salaried full-time."
                  }
                >
                  <AttendanceClockPanel
                    userId={user.id}
                    employmentId={employee.id}
                    serverEvents={attendanceEvents.map((e) => ({ kind: e.kind, deviceAt: e.deviceAt }))}
                    requiresClocking={requiresClocking}
                    timezone={clockTz}
                    assignmentId={attachShift?.id}
                    workplaceId={attachShift ? demandById.get(attachShift.shiftId)?.workplaceId : clockWorkplaceId}
                    shiftStartsAt={nextRostered?.startsAt}
                    shiftEndsAt={nextRostered?.endsAt}
                    timeViewHref={`/candidate/employee?${empQuery}view=time`}
                    correctionsHref={`/candidate/employee?${empQuery}view=time`}
                    clockInArea={clockInArea}
                  />
                </SurfaceSection>
              ) : null}

              <SurfaceSection title="Pay period">
                <p className="flex items-start gap-3 text-sm">
                  <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <Banknote className="size-4" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-foreground">{payLine}</span>
                    <Link href={`/candidate/employee?${empQuery}view=pay`} className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline">
                      View pay <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </span>
                </p>
              </SurfaceSection>

              {requestAttention > 0 || attentionTasks.length > 0 ? (
                <SurfaceSection title="Needs attention" description="Requests and proposals waiting on you.">
                  <ul className="space-y-2 text-sm">
                    {attentionTasks.map((x) => (
                      <li key={x.id}>
                        <Link href={x.href} className="font-medium text-primary hover:underline">
                          {x.title}
                        </Link>
                        <span className="text-muted-foreground"> — {x.detail}</span>
                      </li>
                    ))}
                    {pendingLeave > 0 ? (
                      <li>
                        {beta ? (
                          <span className="font-medium text-muted-foreground">
                            {pendingLeave} leave request{pendingLeave === 1 ? "" : "s"} pending
                          </span>
                        ) : (
                          <Link href={`/candidate/employee?${empQuery}view=requests`} className="font-medium text-primary hover:underline">
                            {pendingLeave} leave request{pendingLeave === 1 ? "" : "s"} pending
                          </Link>
                        )}
                      </li>
                    ) : null}
                    {pendingExtra > 0 ? (
                      <li>
                        {beta ? (
                          <span className="font-medium text-muted-foreground">
                            {pendingExtra} extra-hours request{pendingExtra === 1 ? "" : "s"} pending
                          </span>
                        ) : (
                          <Link href={`/candidate/employee?${empQuery}view=requests`} className="font-medium text-primary hover:underline">
                            {pendingExtra} extra-hours request{pendingExtra === 1 ? "" : "s"} pending
                          </Link>
                        )}
                      </li>
                    ) : null}
                  </ul>
                </SurfaceSection>
              ) : (
                <SurfaceSection title="Needs attention">
                  <p className="text-sm text-muted-foreground">Nothing needs your action right now.</p>
                </SurfaceSection>
              )}

              {gettingStarted && onboardingOpen.length ? (
                <SurfaceSection
                  title="Onboarding"
                  description="Finish these before your first shift / payroll readiness."
                  action={
                    <Button asChild size="sm" variant="secondary">
                      <Link href={`/candidate/employee?${empQuery}view=employment`}>Open checklist</Link>
                    </Button>
                  }
                >
                  <ul className="space-y-1.5 text-sm">
                    {onboardingOpen.map((t) => (
                      <li key={t.id} className="flex flex-wrap items-center gap-2">
                        <span className="flex-1">
                          {t.label} — {t.status.replaceAll("_", " ")}
                        </span>
                        {t.status === "not_started" || t.status === "needs_changes" ? <TaskSubmitButton taskId={t.id} /> : null}
                      </li>
                    ))}
                  </ul>
                </SurfaceSection>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {view === "time" && employee ? (
        <div className="space-y-3">
          {gettingStarted ? (
            <SurfaceSection title="Clock & breaks" description="Clocking opens after your employer makes you active.">
              <p className="text-sm text-muted-foreground">Finish onboarding first. Your employer will make you active when you are ready for shifts.</p>
            </SurfaceSection>
          ) : employee.status === "active" ? (
            <SurfaceSection title="Clock & breaks" description="Worked time is evidence from punches; pay still needs approval.">
              <AttendanceClockPanel
                userId={user.id}
                employmentId={employee.id}
                serverEvents={attendanceEvents.map((e) => ({ kind: e.kind, deviceAt: e.deviceAt }))}
                requiresClocking={requiresClocking}
                timezone={clockTz}
                assignmentId={attachShift?.id}
                workplaceId={attachShift ? demandById.get(attachShift.shiftId)?.workplaceId : clockWorkplaceId}
                shiftStartsAt={nextRostered?.startsAt}
                shiftEndsAt={nextRostered?.endsAt}
                timeViewHref={`/candidate/employee?${empQuery}view=time`}
                correctionsHref={`/candidate/employee?${empQuery}view=time`}
                clockInArea={clockInArea}
              />
            </SurfaceSection>
          ) : null}
          <SurfaceSection title="Planned vs actual" description="Rostered shifts compared with punched attendance and submitted timesheets.">
            {(() => {
              const thisWeek = mondayOf(zonedParts(new Date(), clockTz).date);
              const planned = assignments
                .filter((a) => a.status === "confirmed" || a.status === "accepted")
                .map((a) => {
                  const d = demandById.get(a.shiftId);
                  return { startsAt: a.startsAt, paidMinutes: breakTotals(d?.breaks ?? [], a.startsAt, a.endsAt).paidWorkMinutes };
                });
              const worked = ownTimesheets
                .filter((t) => t.status === "approved" || t.status === "submitted")
                .map((t) => ({ startsAt: t.startsAt, paidMinutes: breakTotals(t.breaks ?? [], t.startsAt, t.endsAt).spanMinutes - (t.unpaidBreakMinutes ?? breakTotals(t.breaks ?? [], t.startsAt, t.endsAt).unpaidBreakMinutes) }));
              const [last, current, next] = weeksOfHours({ timeZone: clockTz, firstWeek: addDaysToDate(thisWeek, -7), weeks: 3, planned, worked });
              const box = (label: string, w: typeof current) =>
                w ? (
                  <div key={label} className="rounded-lg border border-border px-3 py-2.5">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-1 text-sm">
                      <span className="font-semibold">{hoursLabel(w.plannedMinutes)}</span> rostered · <span className="font-semibold">{hoursLabel(w.workedMinutes)}</span> worked
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {w.days
                        .filter((d) => d.plannedMinutes || d.workedMinutes)
                        .map((d) => `${new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" })} ${hoursLabel(d.plannedMinutes)}/${hoursLabel(d.workedMinutes)}`)
                        .join(" · ") || "No shifts"}
                    </p>
                  </div>
                ) : null;
              return <div className="mb-3 grid gap-2 sm:grid-cols-3">{[box("Last week", last), box("This week", current), box("Next week", next)]}</div>;
            })()}
            <ul className="space-y-2 text-sm">
              {[...assignments]
                .filter((a) => a.status === "confirmed" || a.status === "accepted")
                .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
                .slice(0, 14)
                .map((a) => {
                  const d = demandById.get(a.shiftId);
                  const tz = d?.timezone ?? clockTz;
                  const sheet = ownTimesheets.find((t) => t.assignmentId === a.id || (t.startsAt >= a.startsAt && t.startsAt < a.endsAt));
                  const punches = attendanceEvents.filter((e) => e.assignmentId === a.id || e.shiftAssignmentId === a.id || (e.deviceAt >= a.startsAt && e.deviceAt <= a.endsAt));
                  return (
                    <li key={a.id} className="rounded-lg border border-border px-3 py-2.5">
                      <p className="font-medium">
                        {fmtShift(a.startsAt, tz)} – {fmtTime(a.endsAt, tz)} · {d?.workplaceLabel ?? "Workplace"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Planned · {a.status}
                        {sheet ? ` · Timesheet ${sheet.status}${sheet.source === "attendance" ? " (from punches)" : ""}` : " · No timesheet yet"}
                        {punches.length ? ` · ${punches.length} punch${punches.length === 1 ? "" : "es"}` : " · No punches"}
                      </p>
                    </li>
                  );
                })}
              {!assignments.some((a) => a.status === "confirmed" || a.status === "accepted") ? <li className="text-muted-foreground">No confirmed shifts to compare yet.</li> : null}
            </ul>
          </SurfaceSection>
          <SurfaceSection title="Recent Shifts" description="Original evidence — corrections never rewrite these.">
            {selectedActivityDay ? (
              <ShiftActivityDay
                day={selectedActivityDay}
                events={activityByDay.get(selectedActivityDay) ?? []}
                assignments={assignments.filter((a) => zonedParts(a.startsAt, demandById.get(a.shiftId)?.timezone ?? clockTz).date === selectedActivityDay)}
                demandById={demandById}
                timeZone={clockTz}
                backHref={timeHref}
              />
            ) : (
              <div className="space-y-3">
                {currentActivityDay ? (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">{calendarDayLabel(currentActivityDay)}</p>
                    <PunchList events={activityByDay.get(currentActivityDay) ?? []} timeZone={clockTz} empty="No activity recorded for this shift yet." />
                  </div>
                ) : null}
                {pastActivityDays.length ? (
                  <ul className="space-y-2">
                    {pastActivityDays.map((day) => (
                      <li key={day}>
                        <Link
                          href={`${timeHref}&day=${day}`}
                          scroll={false}
                          className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm font-medium hover:bg-surface-subtle"
                        >
                          {calendarDayLabel(day)}
                          <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {!currentActivityDay && pastActivityDays.length === 0 ? <p className="text-sm text-muted-foreground">No punches recorded yet.</p> : null}
              </div>
            )}
          </SurfaceSection>
          <SurfaceSection title="Corrections" description="Separate from punches — managers review these before pay.">
            {attendanceCorrections.length ? (
              <ul className="space-y-2 text-sm">
                {attendanceCorrections.map((c) => (
                  <li key={c.id} className="rounded-lg border border-border px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={c.status === "approved" ? "positive" : c.status === "rejected" ? "danger" : "warning"}>{c.status}</Badge>
                      <span>{c.reason}</span>
                    </div>
                    {c.proposedStartsAt && c.proposedEndsAt ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Proposed {fmtShift(c.proposedStartsAt, clockTz)} – {fmtTime(c.proposedEndsAt, clockTz)}
                      </p>
                    ) : null}
                    {c.reviewReason ? <p className="mt-1 text-xs text-muted-foreground">Review: {c.reviewReason}</p> : null}
                    {employmentLive ? (
                      <p className="mt-1.5">
                        <Link
                          href={questionRecordHref({
                            side: "employee",
                            about: "correction",
                            aboutId: c.id,
                            employment: employee.id,
                            employeeId: employee.id,
                          })}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Question this record
                        </Link>
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No correction requests.</p>
            )}
          </SurfaceSection>
        </div>
      ) : null}

      {view === "schedule" && employee ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Schedule</CardTitle>
            {employee.status === "active" ? (
              <Link href={`/candidate/employee?${empQuery}view=pickup`} className="text-sm font-medium text-primary hover:underline">
                Pick up shifts →
              </Link>
            ) : null}
          </CardHeader>
          <CardContent>
            <p className="mb-2 text-xs text-muted-foreground">
              Rostered shifts your employer has assigned or proposed — different from your general availability.
              {employmentEnded
                ? " This employment has ended; responding to new proposals is closed."
                : gettingStarted
                  ? " Your schedule opens after your employer makes you active."
                  : " Cancelled or changed shifts are marked. Swap/cover requests are approved on Schedule, never in chat."}
            </p>
            {shiftSwapRequests.length ? (
              <ul className="mb-3 space-y-2 rounded-lg border border-border bg-surface-subtle p-3 text-sm">
                {shiftSwapRequests.map((r) => {
                  const d = demandById.get(r.shiftId);
                  const highlighted = highlight === r.id;
                  return (
                    <li key={r.id} id={`swap-${r.id}`} className={cn("flex flex-wrap items-center gap-2", highlighted && "rounded-md bg-primary-soft px-1 py-1 ring-1 ring-primary")}>
                      <Badge tone="warning">{r.status}</Badge>
                      <span>
                        {r.fromEmployeeId === employee.id ? "Your" : "Incoming"} swap/cover · {d?.roleTitle ?? "Shift"}
                        {r.toEmployeeId === employee.id ? " (you were asked to cover)" : r.toEmployeeId ? "" : " (open cover)"}
                      </span>
                      {r.toEmployeeId === employee.id && r.status === "requested" && employmentLive ? <ScheduleSwapRespondButtons swapId={r.id} /> : null}
                      {r.fromEmployeeId === employee.id && employmentLive ? <ScheduleSwapWithdrawButton swapId={r.id} /> : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {assignments.length ? (
              <ul className="space-y-1.5 text-sm">
                {[...assignments]
                  .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                  .map((a) => {
                    const d = demandById.get(a.shiftId);
                    const ownBreaks = a.plannedBreaks?.length ? a.plannedBreaks : [];
                    // Planned from the workplace award: show the day's totals, even when the shift is too short for a break.
                    const fromAward = Boolean(a.breakPlanNote?.startsWith("Workplace industry") || a.breakPlanNote?.startsWith("Confirmed MA000004"));
                    const breakText = ownBreaks.length || fromAward
                      ? formatBreakTotals(breakTotals(ownBreaks, a.startsAt, a.endsAt))
                      : a.breakPlanNote
                        ? a.breakPlanNote
                        : "";
                    const focused = (assignmentId && a.id === assignmentId) || (shiftId && a.shiftId === shiftId);
                    const tz = d?.timezone ?? "Australia/Sydney";
                    const canSwap =
                      employmentLive &&
                      mode === "demo" &&
                      demoState &&
                      (a.status === "confirmed" || a.status === "accepted" || a.status === "proposed") &&
                      d &&
                      d.status !== "cancelled" &&
                      new Date(d.startsAt).getTime() > Date.now();
                    const eligible =
                      d && demoState
                        ? internalOptions(demoState, d)
                            .filter((o) => o.employeeId !== employee.id)
                            .map((o) => ({ employeeId: o.employeeId, name: o.name, status: o.status }))
                        : [];
                    return (
                      <li key={a.id} id={`assignment-${a.id}`} className={cn("flex flex-wrap items-center gap-2 rounded-md px-1 py-1", focused && "bg-primary-soft ring-1 ring-primary")}>
                        <span className={d?.status === "cancelled" ? "line-through" : undefined}>
                          {fmtShift(a.startsAt, tz)} – {fmtTime(a.endsAt, tz)} · {d?.roleTitle ?? employee.roleTitle} · {d?.workplaceLabel ?? ""}
                          {d ? ` · ${tz.replace(/_/g, " ")}` : ""}
                          {breakText ? ` · ${breakText}` : ""} ·{" "}
                          <span className="font-medium">{a.status === "proposed" ? "Proposed" : a.status === "accepted" ? "Accepted" : a.status === "confirmed" ? "Confirmed" : a.status}</span>
                          {d?.status === "cancelled" ? " · shift cancelled by employer" : ""}
                        </span>
                        {a.status === "proposed" && employmentLive ? <AssignmentRespondButtons assignmentId={a.id} /> : null}
                        {a.status === "accepted" ? <span className="text-muted-foreground">accepted — waiting for employer confirmation</span> : null}
                        {employmentLive && d?.status === "published" && (a.status === "accepted" || a.status === "confirmed") && new Date(a.startsAt).getTime() - nowMs >= shiftRulesOf(orgBrief?.settings.staffingPlans?.[d.workplaceId]).cancelCutoffHours * 3_600_000 ? (
                          <CancelMyShiftButton assignmentId={a.id} label={`${fmtShift(a.startsAt, tz)} – ${fmtTime(a.endsAt, tz)}`} />
                        ) : null}
                        {canSwap ? <ScheduleRequestSwapButton assignmentId={a.id} eligible={eligible} /> : null}
                      </li>
                    );
                  })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No shifts assigned yet.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {view === "pickup" && employee && employee.status === "active" ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Pick up shifts</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-xs text-muted-foreground">
              Shifts a teammate can&apos;t work, that you&apos;re free for. First to pick one up gets it. Going over {pickup?.approvalHours ?? 38} hours in a week needs your manager&apos;s approval.
              {" "}You can cancel your own shifts up to {shiftRulesOf(orgBrief?.settings.staffingPlans?.[employee.workplaceIds[0] ?? ""]).cancelCutoffHours} hours before they start.
            </p>
            <PickupShiftsList items={(pickup?.shifts ?? []).filter((x) => x.employmentId === employee.id)} approvalHours={pickup?.approvalHours ?? 38} />
          </CardContent>
        </Card>
      ) : null}
      {view === "pickup" && employee && gettingStarted ? (
        <EmptyState title="Pick up shifts" description="Open shifts become available after your employer makes you active." />
      ) : null}

      {view === "pay" && employee ? (
        <div className="space-y-3">
          <SurfaceSection title="Pay period status">
            <p className="text-sm text-foreground">{payLine}</p>
            {schedule ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Schedule: {schedule.label} · {schedule.frequency} · pay day {schedule.payDay}
              </p>
            ) : null}
          </SurfaceSection>
          <SurfaceSection title="Payslips" description="Synthetic estimates until verified calculation exists — no bank-arrival promise.">
            {slips.length ? (
              <ul className="space-y-2 text-sm">
                {slips.map((s) => {
                  const run = orgRuns.find((r) => r.id === s.payRunId);
                  return (
                    <li key={s.id} className="rounded-lg border border-border px-3 py-2.5">
                      <p className="font-medium tabular-nums">
                        Net ${(s.netCents / 100).toFixed(2)}
                        {run ? (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {run.periodStartsAt.slice(0, 10)} – {run.periodEndsAt.slice(0, 10)}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-muted-foreground tabular-nums">
                        Gross ${(s.grossCents / 100).toFixed(2)} · tax ${(s.taxCents / 100).toFixed(2)} · super ${(s.superCents / 100).toFixed(2)}
                      </p>
                      {employmentLive ? (
                        <p className="mt-1.5">
                          <Link
                            href={questionRecordHref({
                              side: "employee",
                              about: "payslip",
                              aboutId: s.id,
                              employment: employee.id,
                              employeeId: employee.id,
                            })}
                            className="text-xs font-medium text-primary hover:underline"
                          >
                            Question this record
                          </Link>
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No payslips yet. Approved timesheets appear here once your employer finalises a pay run.</p>
            )}
          </SurfaceSection>
          {employmentLive ? (
            <p className="text-sm">
              <Link href={`/candidate/employee?${empQuery}view=timesheets`} className="font-medium text-primary hover:underline">
                Review timesheets
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      {view === "more" && employee ? (
        <SurfaceSection title="More" description="Requests, availability, employment docs, and settings.">
          <div className="grid gap-1 sm:grid-cols-2">
            {employmentLive ? (
              <WorkspaceLink href={`/candidate/employee?${empQuery}view=requests`} label="Requests" detail="Leave, absences, and extra hours" icon={ClipboardList} disabled={beta} />
            ) : null}
            {employmentLive ? <WorkspaceLink href={`/candidate/employee?${empQuery}view=pickup`} label="Pick up shifts" detail="Extra shifts a teammate can't work" icon={CalendarClock} /> : null}
            <WorkspaceLink href={`/candidate/employee?${empQuery}view=time`} label="Time & attendance" detail="Clock, punches, planned vs actual" icon={Clock} />
            <WorkspaceLink href={`/candidate/employee?${empQuery}view=timesheets`} label="Timesheets" detail={employmentEnded ? "Historical hours" : "Hours from roster and exceptions"} icon={Clock} />
            {employmentLive ? <WorkspaceLink href={`/candidate/employee?${empQuery}view=availability`} label="Availability" detail="What managers use when rostering" icon={CalendarClock} /> : null}
            <WorkspaceLink href={`/candidate/employee?${empQuery}view=employment`} label="Employment & docs" detail="Role, onboarding, agreements, and historical pay" icon={ClipboardList} />
            {employmentLive ? <WorkspaceLink href="/candidate/messages?view=team" label="Team messages" detail={`Workplace chat with ${orgName}`} icon={MessageSquare} /> : null}
            <WorkspaceLink href="/candidate/settings" label="Settings" detail="Account and notification preferences" icon={Settings} />
            <WorkspaceLink href="/candidate/dashboard" label="Personal Job Search" detail="Your applications and Find work — private from your employer" icon={ArrowRight} />
          </div>
        </SurfaceSection>
      ) : null}

      {view === "timesheets" && employee ? (
        <>
          <Card className="mb-4">
            <CardHeader>
              <CardTitle>My Timesheets</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-2 text-xs text-muted-foreground">
                Hours from confirmed roster shifts appear here automatically for pay. Manual submissions are only for unrostered or exceptional work and need manager approval.
              </p>
              {ownTimesheets.length ? (
                <ul className="space-y-1.5 text-sm">
                  {ownTimesheets.map((t) => {
                    const mins = Math.max(
                      0,
                      Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60000) -
                        (t.unpaidBreakMinutes ?? t.breaks.reduce((s, b) => s + (!b.paid ? Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60000)) : 0), 0)),
                    );
                    const focused = timesheetId === t.id;
                    return (
                      <li key={t.id} id={`timesheet-${t.id}`} className={cn("rounded-md px-1 py-1", focused && "bg-primary-soft ring-1 ring-primary")}>
                        {new Date(t.startsAt).toLocaleDateString("en-AU")} · {t.roleTitle} · {t.workplaceLabel} · {(mins / 60).toFixed(2)} hrs · <span className="font-medium">{t.status}</span>
                        {t.source === "roster" ? " · from roster" : ""}
                        {t.status === "approved" ? " (ready for pay — not paid until your employer confirms payment)" : " (awaiting approval)"}
                        {t.returnReason ? ` · returned: ${t.returnReason}` : ""}
                        {employmentLive ? (
                          <>
                            {" · "}
                            <Link
                              href={questionRecordHref({
                                side: "employee",
                                about: "timesheet",
                                aboutId: t.id,
                                employment: employee.id,
                                employeeId: employee.id,
                              })}
                              className="font-medium text-primary hover:underline"
                            >
                              Question this record
                            </Link>
                          </>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No timesheets yet — confirmed shifts will show up here.</p>
              )}
            </CardContent>
          </Card>
          {employmentLive ? (
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>Exception timesheet</CardTitle>
                <p className="text-sm text-muted-foreground">Only if you worked hours that were not on the roster. You cannot re-enter hours already sent from a confirmed shift.</p>
              </CardHeader>
              <CardContent>
                <TimesheetForm
                  employeeId={employee.id}
                  confirmation={employee.instrumentConfirmation ?? null}
                  workplaceIndustry={workplaceIndustryForOrg(demoState?.organisations?.find((org) => org.id === employee.orgId)).industry}
                  unpaidMealMinutes={workplaceIndustryForOrg(demoState?.organisations?.find((org) => org.id === employee.orgId)).unpaidMealMinutes}
                />
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}

      {view === "team" && employee && employee.status === "active" ? (
        <div className="space-y-3">
          {demoState?.availabilityRequests?.some((request) => request.employmentId === employee.id && request.status === "pending") ? (
            <Card>
              <CardHeader>
                <CardTitle>Availability request</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>
                  {orgName} has asked you to submit the hours you can work as {employee.roleTitle}. This request is only for this workplace.
                </p>
                <Button asChild>
                  <Link href={`/candidate/employee?employment=${employee.id}&view=availability`}>Submit availability</Link>
                </Button>
              </CardContent>
            </Card>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Workplace conversations with {orgName} only — separate from hiring messages. Team chat opens once your employment is activated by your employer.
          </p>
          {enquiry?.ok ? (
            <RecordEnquiryCard card={enquiry.card} recipientName={enquiry.recipient?.name} />
          ) : wantsEnquiry ? (
            <RecordEnquiryUnavailable aboutLabel={aboutParam && aboutParam in ENQUIRY_ABOUT_LABEL ? ENQUIRY_ABOUT_LABEL[aboutParam as keyof typeof ENQUIRY_ABOUT_LABEL] : undefined} />
          ) : null}
          {mode === "demo" ? (
            <TeamSection userId={user.id} orgId={employee.orgId} conversationId={conversationId} preferOpenUserId={enquiry?.ok ? enquiry.preferOpenUserId : undefined} />
          ) : (
            <EmptyState title="Team messaging coming soon" description="Workplace chat is not wired to production storage yet. Schedule, time, and employment details still load here." />
          )}
        </div>
      ) : null}
      {view === "team" && employee && employee.status !== "active" ? (
        <EmptyState
          title={employmentEnded ? "Team messaging closed" : "Team messaging is not open yet"}
          description={
            employmentEnded
              ? "Active team chat is not available after employment ends. Historical pay and documents remain under Employment."
              : "Onboarding tasks stay on Employment. Workplace chat opens when this employment is active."
          }
        />
      ) : null}

      {view === "availability" && employee ? (
        <WorkplaceAvailabilitySetup
          employmentId={employee.id}
          orgName={workplaceName}
          roleTitle={employee.roleTitle}
          required={false}
          hiring={candidate?.availability}
          otherWorkplaces={copySources}
          current={employee.availability}
          updatedAt={employee.availabilitySubmittedAt}
          requested={Boolean(demoState?.availabilityRequests?.some((request) => request.employmentId === employee.id && request.status === "pending"))}
        />
      ) : null}
      {view === "availability" && employee ? (
        <div className="mt-6">
          <UnavailableDatesEditor
            employmentId={employee.id}
            today={zonedParts(new Date().toISOString(), employee.availability?.timezone || "Australia/Sydney").date}
            initial={(employee.availability?.exceptions ?? [])
              .filter((x) => x.kind === "unavailable")
              .map((x) => ({ date: x.date, startMinutes: x.startsAtMinutes ?? null, endMinutes: x.endsAtMinutes ?? null, note: x.note }))}
          />
        </div>
      ) : null}

      {view === "employment" && employee ? (
        <>
          <Card className="mb-4">
            <CardHeader>
              <CardTitle className="flex flex-wrap gap-2">
                My Employment <Badge>{employmentStatusLabel(employee.status)}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p>
                <span className="font-medium">Company:</span> {orgName}
              </p>
              <p>
                <span className="font-medium">Position:</span> {employee.roleTitle}
              </p>
              <p>
                <span className="font-medium">Employment type:</span> {employee.employmentTypes.join(", ")}
              </p>
              <p>
                <span className="font-medium">Start date:</span> {employee.startDate}
              </p>
              <p>
                <span className="font-medium">Workplaces:</span> {employee.workplaceIds.map((id) => orgBrief?.workplaces.find((w) => w.id === id)?.label ?? id).join(", ") || "—"}
              </p>
              {employee.endDate ? (
                <p>
                  <span className="font-medium">End date:</span> {employee.endDate.slice(0, 10)}
                </p>
              ) : null}
            </CardContent>
          </Card>
          {!employmentEnded ? (
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>Onboarding & setup</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1.5 text-sm">
                  {tasks.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2">
                      <span className="flex-1">
                        {t.label} — {t.status.replaceAll("_", " ")}
                      </span>
                      {t.status === "not_started" || t.status === "needs_changes" ? <TaskSubmitButton taskId={t.id} /> : null}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Payroll setup records status only. Never enter a real TFN, bank account or super member number here.</p>
              </CardContent>
            </Card>
          ) : null}
          {contracts.length ? (
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>Agreements</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {contracts.map((c) => (
                  <div key={c.id} className="space-y-2">
                    <p className="text-sm">
                      Contract · {c.status} · {c.legalEntity} <Badge tone="warning">synthetic template</Badge>
                    </p>
                    {c.status === "issued" && !employmentEnded ? (
                      <>
                        <pre className="rounded-lg bg-surface-subtle p-3 text-xs whitespace-pre-wrap">{c.content}</pre>
                        <SignContractForm contractId={c.id} />
                      </>
                    ) : null}
                    {c.signatures.map((s, i) => (
                      <p key={i} className="text-xs text-muted-foreground">
                        Signed by {s.signerName} at {s.signedAt} (synthetic)
                      </p>
                    ))}
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">Signing here is a synthetic demonstration only — it is not a live legally-binding signing service.</p>
              </CardContent>
            </Card>
          ) : null}
          <p className="text-sm">
            <Link href={`/candidate/employee?${empQuery}view=pay`} className="font-medium text-primary hover:underline">
              View payslips & pay period
            </Link>
          </p>
        </>
      ) : null}

      {view === "requests" && employee && beta ? <EmptyState title="Requests" description="Coming soon." /> : null}

      {view === "requests" && employee && !beta ? (
        employmentEnded ? (
          <EmptyState title="Requests closed" description="This employment has ended — new leave and extra-hours requests cannot be submitted against it." />
        ) : (
          <>
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>Your requests</CardTitle>
                <p className="text-sm text-muted-foreground">Same fields as the employer tracker — status, next action, and withdraw where allowed. Decisions still happen on each source record.</p>
              </CardHeader>
              <CardContent className="space-y-3">
                <RequestTrackerList
                  compact
                  highlightId={highlight}
                  rows={[
                    ...employee.leave.map((l) => presentLeaveRequest(l, employee, {}, { side: "employee" })),
                    ...shiftSwapRequests.map((r) => presentSwapRequest(r, {}, { side: "employee", employmentId: employee.id })),
                    ...extraHoursRequests.map((r) => presentExtraHoursRequest(r, {}, { side: "employee", employmentId: employee.id })),
                    ...assembleRequestTracker({
                      orgId: employee.orgId,
                      corrections: attendanceCorrections,
                      kinds: ["attendance_correction"],
                      openOnly: false,
                    }),
                  ].sort((a, b) => b.sortAt.localeCompare(a.sortAt))}
                  actionsById={Object.fromEntries([
                    ...employee.leave
                      .filter((l) => l.status === "pending")
                      .map((l) => [l.id, <LeaveEmployeeActions key={l.id} leaveId={l.id} startsAt={l.startsAt} endsAt={l.endsAt} note={l.note} />] as const),
                    ...extraHoursRequests.filter((r) => r.status === "pending").map((r) => [r.id, <ExtraHoursButtons key={r.id} requestId={r.id} status={r.status} />] as const),
                    ...shiftSwapRequests.filter((r) => r.status === "requested" || r.status === "accepted").map((r) => [r.id, <ScheduleSwapWithdrawButton key={r.id} swapId={r.id} />] as const),
                  ])}
                  emptyTitle="No requests yet"
                  emptyDescription="Leave, swaps, extra hours, and corrections you raise will list here."
                />
              </CardContent>
            </Card>
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>Leave & absences</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <LeaveForm
                  employmentId={employee.id}
                  annualRemaining={leaveBalanceView(employee).annualRemaining}
                  personalRemaining={leaveBalanceView(employee).personalRemaining}
                  annualAssigned={leaveBalanceView(employee).annualAssigned}
                  personalAssigned={leaveBalanceView(employee).personalAssigned}
                />
              </CardContent>
            </Card>
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>Extra hours</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Open shifts at your employer that still need people. Requesting never assigns you — your manager decides, then confirms on the roster. Your other employers&rsquo; shifts are never
                  shown here.
                </p>
                {(() => {
                  const myRequests = extraHoursRequests;
                  const open =
                    demoState != null
                      ? gapQueue(demoState, employee.orgId).filter((g) => {
                          if (new Date(g.startsAt) <= new Date()) return false;
                          const shift = demoState.shiftDemands?.find((s) => s.id === g.shiftId);
                          if (!shift) return false;
                          const option = internalOptions(demoState, shift).find((o) => o.employeeId === employee.id);
                          return !!option && option.status !== "unavailable";
                        })
                      : [];
                  return open.length ? (
                    <ul className="space-y-1.5 text-sm">
                      {open.map((g) => {
                        const mine = myRequests.find((r) => r.shiftId === g.shiftId && r.status === "pending");
                        return (
                          <li key={g.key} className="flex flex-wrap items-center gap-2">
                            <span>
                              {g.roleTitle} · {new Date(g.startsAt).toLocaleString("en-AU")} – {new Date(g.endsAt).toLocaleString("en-AU")} · needs {g.missing} more
                            </span>
                            {mine ? <ExtraHoursButtons requestId={mine.id} status={mine.status} /> : <ExtraHoursButtons shiftId={g.shiftId} />}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">{mode === "demo" ? "No open shifts right now." : "Open shifts are not available in production storage yet."}</p>
                  );
                })()}
              </CardContent>
            </Card>
          </>
        )
      ) : null}
    </>
  );
}

function PunchList({ events, timeZone, empty }: { events: AttendanceEvent[]; timeZone: string; empty: string }) {
  if (!events.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {[...events].reverse().map((event) => (
        <li key={event.id} className="flex flex-wrap gap-2">
          <Badge tone="outline">{event.kind.replaceAll("_", " ")}</Badge>
          <span className="text-muted-foreground tabular-nums">{fmtShift(event.deviceAt, timeZone)}</span>
          {event.serverReceivedAt ? <span className="text-xs text-muted-foreground">saved</span> : <span className="text-xs text-warning-fg">awaiting server</span>}
        </li>
      ))}
    </ul>
  );
}

function ShiftActivityDay({
  day,
  events,
  assignments,
  demandById,
  timeZone,
  backHref,
}: {
  day: string;
  events: AttendanceEvent[];
  assignments: ShiftAssignment[];
  demandById: Map<string, ShiftDemand>;
  timeZone: string;
  backHref: string;
}) {
  const shown = new Set<string>();
  return (
    <div className="space-y-4">
      <Link href={backHref} scroll={false} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        <ArrowLeft className="size-3.5" aria-hidden />
        Back
      </Link>
      <p className="text-base font-semibold text-navy">{calendarDayLabel(day)}</p>
      {assignments.length
        ? assignments.map((assignment) => {
            const demand = demandById.get(assignment.shiftId);
            const zone = demand?.timezone ?? timeZone;
            const punches = events.filter((event) => (event.assignmentId ?? event.shiftAssignmentId) === assignment.id);
            for (const punch of punches) shown.add(punch.id);
            return (
              <div key={assignment.id} className="space-y-2">
                <p className="text-sm font-medium">
                  {fmtTime(assignment.startsAt, zone)} – {fmtTime(assignment.endsAt, zone)} · {demand?.workplaceLabel ?? "Workplace"}
                </p>
                <PunchList events={punches} timeZone={zone} empty="No activity recorded for this shift." />
              </div>
            );
          })
        : null}
      {events.some((event) => !shown.has(event.id)) ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">Other activity</p>
          <PunchList events={events.filter((event) => !shown.has(event.id))} timeZone={timeZone} empty="" />
        </div>
      ) : null}
      {!assignments.length && !events.length ? <p className="text-sm text-muted-foreground">No shift activity recorded for this day.</p> : null}
    </div>
  );
}

/** "Next shift · starts in 1h 20m", or "Your shift has started". */
function startsInLabel(startsAt: string): string {
  const mins = Math.round((new Date(startsAt).getTime() - Date.now()) / 60_000);
  if (mins <= 0) return "Your shift has started";
  if (mins >= 48 * 60) return `Next shift · in ${Math.round(mins / (24 * 60))} days`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `Next shift · starts in ${h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`}`;
}

function shiftHasStarted(startsAt: string): boolean {
  return new Date(startsAt).getTime() <= Date.now();
}

/** Clock-in is offered from 2 hours before the start. */
function shiftIsSoon(startsAt: string): boolean {
  return new Date(startsAt).getTime() - Date.now() <= 2 * 60 * 60 * 1000;
}
