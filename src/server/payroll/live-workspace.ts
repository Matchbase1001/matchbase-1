import "server-only";
import { WORKPLACE_COLUMNS, workplaceFromRow, type Organisation, type User } from "@/lib/domain/types";
import type {
  AbaExport,
  Employee,
  EmploymentInvitation,
  PayRun,
  PayrollProfile,
  PaySchedule,
  Payslip,
  ShiftAssignment,
  ShiftDemand,
  Timesheet,
} from "@/lib/domain/workforce";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { mapOrganisation } from "@/server/auth/supabase-context";
import { getSessionUser } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { StorageError } from "@/server/db/errors";
import { DEMO_STATE_VERSION, type DemoState } from "@/server/demo/state";
import { serviceClient } from "@/server/supabase/clients";
import { livePayrollAls, livePayrollStore, markLivePayrollState } from "@/server/payroll/live-als";
import { allPages } from "@/server/db/paging";
import { dropDisallowedNulls } from "@/server/db/not-null-defaults";

export { isLivePayrollWorkspace, livePayrollStore, markLivePayrollDirty } from "@/server/payroll/live-als";

function emptyLiveState(): DemoState {
  return markLivePayrollState({
    version: DEMO_STATE_VERSION,
    seededAt: new Date().toISOString(),
    users: [],
    credentials: [],
    organisations: [],
    members: [],
    permissionSets: [],
    orgInvitations: [],
    jobs: [],
    candidates: [],
    applications: [],
    clarifications: [],
    shortlists: [],
    savedFilters: [],
    interviews: [],
    talentPools: [],
    candidateInvitations: [],
    hiringScenarios: [],
    plans: [],
    subscriptions: [],
    usage: [],
    invoices: [],
    notifications: [],
    auditLogs: [],
    dataAccessLogs: [],
    importJobs: [],
    matchingRuns: [],
    supportIssues: [],
    deletionRequests: [],
    employees: [],
    shiftDemands: [],
    shiftAssignments: [],
    offers: [],
    contracts: [],
    onboardingTasks: [],
    payrollProfiles: [],
    paySchedules: [],
    payrollHandoffs: [],
    timesheets: [],
    attendanceEvents: [],
    attendanceCorrections: [],
    payRuns: [],
    payslips: [],
    abaExports: [],
    paymentSubmissions: [],
    stpSubmissions: [],
    superSandboxSubmissions: [],
    outboxEvents: [],
    employmentInvitations: [],
    availabilityRequests: [],
    employeeImportBatches: [],
    offboardingCases: [],
  });
}

function asRecord(row: unknown): Record<string, unknown> {
  return row && typeof row === "object" ? (row as Record<string, unknown>) : {};
}

function extrasOf(row: Record<string, unknown>): Record<string, unknown> {
  return row.extras && typeof row.extras === "object" ? (row.extras as Record<string, unknown>) : {};
}

function camelEmployee(row: Record<string, unknown>): Employee {
  const extras = extrasOf(row);
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    userId: row.user_id ? String(row.user_id) : undefined,
    candidateId: row.candidate_id ? String(row.candidate_id) : undefined,
    sourceOfferId: row.source_offer_id ? String(row.source_offer_id) : undefined,
    sourceApplicationId: row.source_application_id ? String(row.source_application_id) : undefined,
    sourceInvitationId: row.source_invitation_id ? String(row.source_invitation_id) : undefined,
    fullName: String(row.full_name ?? ""),
    email: String(row.email ?? ""),
    workplaceIds: Array.isArray(row.workplace_ids) ? (row.workplace_ids as string[]) : [],
    roleTitle: String(row.role_title ?? ""),
    skills: Array.isArray(row.skills) ? (row.skills as string[]) : [],
    qualifications: Array.isArray(row.qualifications) ? (row.qualifications as Employee["qualifications"]) : [],
    employmentTypes: Array.isArray(row.employment_types) ? (row.employment_types as Employee["employmentTypes"]) : [],
    startDate: String(row.start_date ?? "").slice(0, 10),
    endDate: row.end_date ? String(row.end_date).slice(0, 10) : undefined,
    terminationReason: row.termination_reason as Employee["terminationReason"],
    hourlyRateCents: typeof row.hourly_rate_cents === "number" ? row.hourly_rate_cents : undefined,
    payArrangement: row.pay_arrangement as Employee["payArrangement"],
    salaryCentsWeekly: typeof row.salary_cents_weekly === "number" ? row.salary_cents_weekly : undefined,
    status: (row.status as Employee["status"]) ?? "pending",
    availability: row.availability as Employee["availability"],
    availabilitySubmittedAt: row.availability_submitted_at ? String(row.availability_submitted_at) : undefined,
    leave: Array.isArray(row.leave) ? (row.leave as Employee["leave"]) : [],
    maxWeeklyHours: typeof row.max_weekly_hours === "number" ? row.max_weekly_hours : undefined,
    conditions: row.conditions as Employee["conditions"],
    instrumentConfirmation: row.instrument_confirmation as Employee["instrumentConfirmation"],
    contractPolicy: row.contract_policy as Employee["contractPolicy"],
    classificationChanges: row.classification_changes as Employee["classificationChanges"],
    rulesVerified: Boolean(row.rules_verified),
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
    ...(extras as Partial<Employee>),
  };
}

function employeeRow(employee: Employee): Record<string, unknown> {
  const {
    id,
    orgId,
    userId,
    candidateId,
    sourceOfferId,
    sourceApplicationId,
    sourceInvitationId,
    fullName,
    email,
    workplaceIds,
    roleTitle,
    skills,
    qualifications,
    employmentTypes,
    startDate,
    endDate,
    terminationReason,
    hourlyRateCents,
    payArrangement,
    salaryCentsWeekly,
    status,
    availability,
    availabilitySubmittedAt,
    leave,
    maxWeeklyHours,
    conditions,
    instrumentConfirmation,
    contractPolicy,
    classificationChanges,
    rulesVerified,
    version,
    createdAt,
    updatedAt,
    ...extras
  } = employee;
  return {
    id,
    org_id: orgId,
    user_id: userId ?? null,
    candidate_id: candidateId ?? null,
    source_offer_id: sourceOfferId ?? null,
    source_application_id: sourceApplicationId ?? null,
    source_invitation_id: sourceInvitationId ?? null,
    full_name: fullName,
    email,
    workplace_ids: workplaceIds ?? [],
    role_title: roleTitle,
    skills: skills ?? [],
    qualifications: qualifications ?? [],
    employment_types: employmentTypes ?? [],
    start_date: startDate,
    end_date: endDate ?? null,
    termination_reason: terminationReason ?? null,
    hourly_rate_cents: hourlyRateCents ?? null,
    pay_arrangement: payArrangement ?? null,
    salary_cents_weekly: salaryCentsWeekly ?? null,
    status,
    availability: availability ?? null,
    availability_submitted_at: availabilitySubmittedAt ?? null,
    leave: leave ?? [],
    max_weekly_hours: maxWeeklyHours ?? null,
    conditions: conditions ?? null,
    instrument_confirmation: instrumentConfirmation ?? null,
    contract_policy: contractPolicy ?? null,
    classification_changes: classificationChanges ?? null,
    rules_verified: rulesVerified ?? false,
    version: version ?? 1,
    created_at: createdAt,
    updated_at: updatedAt,
    extras,
  };
}

function profileFromRow(row: Record<string, unknown>): PayrollProfile {
  const extras = extrasOf(row);
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    employeeId: String(row.employee_id),
    taxDeclarationStatus: (row.tax_declaration_status as PayrollProfile["taxDeclarationStatus"]) ?? "missing",
    bankStatus: (row.bank_status as PayrollProfile["bankStatus"]) ?? "missing",
    superStatus: (row.super_status as PayrollProfile["superStatus"]) ?? "missing",
    classification: row.classification ? String(row.classification) : undefined,
    payScheduleId: row.pay_schedule_id ? String(row.pay_schedule_id) : undefined,
    bankMasked: row.bank_masked ? String(row.bank_masked) : undefined,
    updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
    version: Number(row.version ?? 1),
    ...(extras as Partial<PayrollProfile>),
  };
}

function profileRow(profile: PayrollProfile): Record<string, unknown> {
  const { id, orgId, employeeId, taxDeclarationStatus, bankStatus, superStatus, classification, payScheduleId, bankMasked, updatedAt, version, tfn: _tfn, ...extras } = profile;
  return {
    id,
    org_id: orgId,
    employee_id: employeeId,
    tax_declaration_status: taxDeclarationStatus,
    bank_status: bankStatus,
    super_status: superStatus,
    classification: classification ?? null,
    pay_schedule_id: payScheduleId ?? null,
    bank_masked: bankMasked ?? null,
    updated_at: updatedAt,
    version,
    extras,
  };
}

function scheduleFromRow(row: Record<string, unknown>): PaySchedule {
  const extras = extrasOf(row);
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    label: String(row.label ?? ""),
    frequency: (row.frequency as PaySchedule["frequency"]) ?? "weekly",
    payDay: String(row.pay_day ?? ""),
    periodAnchor: typeof extras.periodAnchor === "string" ? extras.periodAnchor : undefined,
    paymentAnchor: typeof extras.paymentAnchor === "string" ? extras.paymentAnchor : undefined,
  };
}

function runFromRow(row: Record<string, unknown>): PayRun {
  const extras = extrasOf(row);
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    payScheduleId: row.pay_schedule_id ? String(row.pay_schedule_id) : undefined,
    unscheduled: extras.unscheduled === true,
    periodStartsAt: String(row.period_starts_at ?? "").slice(0, 10),
    periodEndsAt: String(row.period_ends_at ?? "").slice(0, 10),
    payDate: String(row.pay_date ?? "").slice(0, 10),
    status: (row.status as PayRun["status"]) ?? "draft",
    synthetic: row.synthetic !== false,
    rulePackId: String(row.rule_pack_id ?? SYNTHETIC_RULE_PACK.id),
    inputSnapshot: Array.isArray(row.input_snapshot) ? (row.input_snapshot as PayRun["inputSnapshot"]) : [],
    inputFingerprints: row.input_fingerprints && typeof row.input_fingerprints === "object" ? (row.input_fingerprints as Record<string, string>) : undefined,
    linesByEmployee: Array.isArray(row.lines_by_employee) ? (row.lines_by_employee as PayRun["linesByEmployee"]) : [],
    totals: (row.totals as PayRun["totals"]) ?? { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 },
    approvedBy: row.approved_by ? String(row.approved_by) : undefined,
    createdBy: typeof extras.createdBy === "string" ? extras.createdBy : undefined,
    superPayment: extras.superPayment as PayRun["superPayment"],
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
  };
}

function payslipFromRow(row: Record<string, unknown>): Payslip {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    payRunId: String(row.pay_run_id),
    employeeId: String(row.employee_id),
    synthetic: row.synthetic !== false,
    lines: Array.isArray(row.lines) ? (row.lines as Payslip["lines"]) : [],
    grossCents: Number(row.gross_cents ?? 0),
    taxCents: Number(row.tax_cents ?? 0),
    superCents: Number(row.super_cents ?? 0),
    netCents: Number(row.net_cents ?? 0),
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
  };
}

function timesheetFromRow(row: Record<string, unknown>): Timesheet {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    employeeId: String(row.employee_id),
    shiftId: row.shift_id ? String(row.shift_id) : undefined,
    assignmentId: row.assignment_id ? String(row.assignment_id) : undefined,
    source: row.source as Timesheet["source"],
    earningsRate: row.earnings_rate as Timesheet["earningsRate"],
    workplaceLabel: String(row.workplace_label ?? ""),
    roleTitle: String(row.role_title ?? ""),
    timezone: String(row.timezone ?? "Australia/Sydney"),
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    breaks: Array.isArray(row.breaks) ? (row.breaks as Timesheet["breaks"]) : [],
    status: (row.status as Timesheet["status"]) ?? "draft",
    revision: Number(row.revision ?? 1),
    submittedBy: String(row.submitted_by ?? ""),
    approvedBy: row.approved_by ? String(row.approved_by) : undefined,
    returnReason: row.return_reason ? String(row.return_reason) : undefined,
    unpaidBreakMinutes: typeof row.unpaid_break_minutes === "number" ? row.unpaid_break_minutes : undefined,
    unrostered: Boolean(row.unrostered),
    reservedByPayRunId: row.reserved_by_pay_run_id ? String(row.reserved_by_pay_run_id) : undefined,
    consumedByPayRunId: row.consumed_by_pay_run_id ? String(row.consumed_by_pay_run_id) : undefined,
    correctsTimesheetId: row.corrects_timesheet_id ? String(row.corrects_timesheet_id) : undefined,
    attendanceEventIds: Array.isArray(row.attendance_event_ids) ? (row.attendance_event_ids as string[]) : undefined,
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
  };
}

function invitationFromRow(row: Record<string, unknown>): EmploymentInvitation {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    candidateId: String(row.candidate_id),
    jobId: row.job_id ? String(row.job_id) : undefined,
    workplaceId: row.workplace_id ? String(row.workplace_id) : undefined,
    roleTitle: String(row.role_title ?? ""),
    message: String(row.message ?? ""),
    status: (row.status as EmploymentInvitation["status"]) ?? "pending",
    sentBy: String(row.sent_by ?? ""),
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    respondedAt: row.responded_at ? String(row.responded_at) : undefined,
    employmentId: row.employment_id ? String(row.employment_id) : undefined,
    version: Number(row.version ?? 1),
  };
}

const SHIFT_COLUMNS = [
  "id", "orgId", "workplaceId", "workplaceLabel", "roleTitle", "requiredSkills", "preferredSkills", "requiredQualifications",
  "startsAt", "endsAt", "timezone", "requiredHeadcount", "breaks", "status", "revision", "createdBy", "createdAt", "updatedAt",
] as const;
const ASSIGNMENT_COLUMNS = [
  "id", "orgId", "shiftId", "employeeId", "startsAt", "endsAt", "status", "version", "plannedBreaks", "breakPlanNote", "createdAt", "updatedAt",
] as const;

const camelKey = (key: string) => key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
const snakeKey = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

function camelRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[camelKey(k)] = v;
  return out as T;
}

function snakeRow(obj: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (obj[key] !== undefined) out[snakeKey(key)] = obj[key];
  return out;
}

function shiftFromRow(row: Record<string, unknown>): ShiftDemand {
  const shift = camelRow<ShiftDemand>(row);
  shift.breaks ??= [];
  shift.requiredSkills ??= [];
  shift.preferredSkills ??= [];
  shift.requiredQualifications ??= [];
  return shift;
}

function assignmentFromRow(row: Record<string, unknown>): ShiftAssignment {
  const assignment = camelRow<ShiftAssignment>(row);
  if (assignment.breakPlanNote === null) assignment.breakPlanNote = undefined;
  return assignment;
}

/** Shift ids read at load, so a shift removed during the request is deleted on save. */
const loadedRoster = new WeakMap<object, Set<string>>();
/** Saved form of each roster row at load, so only changed rows are written back. */
const loadedRosterRows = new WeakMap<object, Map<string, string>>();
function rememberLoadedRoster(state: DemoState, ids: string[]) {
  const set = loadedRoster.get(state) ?? new Set<string>();
  for (const id of ids) set.add(id);
  loadedRoster.set(state, set);
}
function rememberRosterRows(state: DemoState, shifts: ShiftDemand[], assignments: ShiftAssignment[]) {
  const map = loadedRosterRows.get(state) ?? new Map<string, string>();
  for (const x of shifts) map.set(`s:${x.id}`, JSON.stringify(snakeRow(x as unknown as Record<string, unknown>, SHIFT_COLUMNS)));
  for (const x of assignments) map.set(`a:${x.id}`, JSON.stringify(snakeRow(x as unknown as Record<string, unknown>, ASSIGNMENT_COLUMNS)));
  loadedRosterRows.set(state, map);
}
function changedRows(state: DemoState, prefix: "s" | "a", rows: Record<string, unknown>[]) {
  const before = loadedRosterRows.get(state);
  if (!before) return rows;
  return rows.filter((r) => before.get(`${prefix}:${String(r.id)}`) !== JSON.stringify(r));
}

async function selectOrg(table: string, orgId: string) {
  // Paged: 300 staff build well past 1,000 timesheets and payslips, and the
  // Data API stops at 1,000 rows without saying so.
  const { data, error } = await allPages(serviceClient().from(table).select("*").eq("org_id", orgId));
  if (error) {
    if (/does not exist|schema cache/i.test(error.message)) return [];
    throw new StorageError(`Could not load ${table}: ${error.message}`, "unavailable", { cause: error });
  }
  return (data ?? []).map(asRecord);
}

export async function loadLivePayrollState(orgIds: string[], user?: User): Promise<DemoState> {
  const state = emptyLiveState();
  if (user) state.users.push(user);
  const sb = serviceClient();

  for (const orgId of orgIds) {
    const [{ data: orgRow, error: orgError }, { data: memberRows }, { data: workplaceRows, error: workplaceError }, employees, timesheets, profiles, schedules, runs, slips, abas, invitations, tasks, payments, stps, shiftRows, assignmentRows] = await Promise.all([
      sb.from("organisations").select("*").eq("id", orgId).maybeSingle(),
      sb.from("org_members").select("*").eq("org_id", orgId),
      sb.from("org_workplaces").select(WORKPLACE_COLUMNS).eq("org_id", orgId),
      selectOrg("employees", orgId),
      selectOrg("timesheets", orgId),
      selectOrg("payroll_profiles", orgId),
      selectOrg("pay_schedules", orgId),
      selectOrg("pay_runs", orgId),
      selectOrg("payslips", orgId),
      selectOrg("aba_exports", orgId),
      selectOrg("employment_invitations", orgId),
      selectOrg("onboarding_tasks", orgId),
      selectOrg("payment_submissions", orgId),
      selectOrg("stp_submissions", orgId),
      selectOrg("shift_demands", orgId),
      selectOrg("shift_assignments", orgId),
    ]);
    if (orgError) throw new StorageError(`Could not load organisation: ${orgError.message}`, "unavailable", { cause: orgError });
    if (workplaceError) throw new StorageError(`Could not load workplaces: ${workplaceError.message}`, "unavailable", { cause: workplaceError });
    if (orgRow) {
      const org = mapOrganisation(orgRow as Record<string, unknown>);
      org.workplaces = (workplaceRows ?? []).map((row) => workplaceFromRow(row as Record<string, unknown>));
      state.organisations.push(org);
    }

    for (const row of memberRows ?? []) {
      const member = asRecord(row);
      state.members.push({
        id: String(member.id),
        orgId: String(member.org_id),
        userId: String(member.user_id),
        role: member.role as DemoState["members"][number]["role"],
        title: String(member.title ?? ""),
        assignedJobIds: Array.isArray(member.assigned_job_ids) ? (member.assigned_job_ids as string[]) : [],
        joinedAt: String(member.joined_at ?? new Date(0).toISOString()),
      });
    }

    const userIds = [...new Set(state.members.filter((m) => m.orgId === orgId).map((m) => m.userId))];
    if (userIds.length) {
      const { data: profileRows } = await sb.from("profiles").select("id, email, name").in("id", userIds);
      for (const profile of profileRows ?? []) {
        const row = asRecord(profile);
        if (!state.users.some((u) => u.id === String(row.id))) {
          state.users.push({ id: String(row.id), email: String(row.email ?? ""), name: String(row.name ?? "Team member"), createdAt: new Date(0).toISOString(), isDemo: false });
        }
      }
    }

    state.employees!.push(...employees.map(camelEmployee));
    // Roster rows. Without these, shifts made on the live site were never read back or saved.
    const shifts = shiftRows.map(shiftFromRow);
    const assignments = assignmentRows.map(assignmentFromRow);
    state.shiftDemands!.push(...shifts);
    state.shiftAssignments!.push(...assignments);
    rememberLoadedRoster(state, shifts.map((x) => x.id));
    rememberRosterRows(state, shifts, assignments);
    state.timesheets!.push(...timesheets.map(timesheetFromRow));
    state.payrollProfiles!.push(...profiles.map(profileFromRow));
    state.paySchedules!.push(...schedules.map(scheduleFromRow));
    state.payRuns!.push(...runs.map(runFromRow));
    state.payslips!.push(...slips.map(payslipFromRow));
    state.abaExports!.push(
      ...abas.map(
        (row): AbaExport => ({
          id: String(row.id),
          orgId: String(row.org_id),
          payRunId: String(row.pay_run_id),
          contentHash: String(row.content_hash ?? ""),
          totalCents: Number(row.total_cents ?? 0),
          recordCount: Number(row.record_count ?? 0),
          actorId: String(row.actor_id ?? ""),
          createdAt: String(row.created_at ?? new Date(0).toISOString()),
          downloads: Array.isArray(row.downloads) ? (row.downloads as AbaExport["downloads"]) : [],
          externalStatus: (row.external_status as AbaExport["externalStatus"]) ?? "exported",
        }),
      ),
    );
    state.employmentInvitations!.push(...invitations.map(invitationFromRow));
    state.onboardingTasks!.push(
      ...tasks.map((row) => ({
        id: String(row.id),
        orgId: String(row.org_id),
        employeeId: String(row.employee_id),
        kind: row.kind as (DemoState["onboardingTasks"] extends (infer T)[] | undefined ? T : never)["kind"],
        label: String(row.label ?? ""),
        status: row.status as (DemoState["onboardingTasks"] extends (infer T)[] | undefined ? T : never)["status"],
        provenance: String(row.provenance ?? ""),
        updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
      })),
    );
    state.paymentSubmissions!.push(
      ...payments.map((row) => ({
        id: String(row.id),
        orgId: String(row.org_id),
        payRunId: String(row.pay_run_id),
        idempotencyKey: String(row.idempotency_key ?? row.id),
        channel: "sandbox" as const,
        status: "queued" as const,
        amountCents: 0,
        providerRef: row.provider_ref ? String(row.provider_ref) : undefined,
        failureReason: row.last_error ? String(row.last_error) : undefined,
        createdAt: String(row.created_at ?? new Date(0).toISOString()),
        updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
      })),
    );
    state.stpSubmissions!.push(
      ...stps.map((row) => ({
        id: String(row.id),
        orgId: String(row.org_id),
        payRunId: String(row.pay_run_id),
        idempotencyKey: String(row.idempotency_key ?? row.id),
        channel: "sandbox" as const,
        status: row.status === "accepted" ? ("accepted" as const) : row.status === "rejected" ? ("rejected" as const) : ("queued" as const),
        label: "Sandbox STP — not lodged with the ATO",
        createdAt: String(row.created_at ?? new Date(0).toISOString()),
        updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
      })),
    );
  }

  return state;
}

async function upsertRows(table: string, rows: Record<string, unknown>[], onConflict = "id") {
  if (!rows.length) return;
  // A null for a NOT NULL column with a default (e.g. a new person's "conditions") would fail the whole batch;
  // leave it out so the database default applies.
  rows = rows.map((r) => dropDisallowedNulls(table, r));
  const { error } = await serviceClient().from(table).upsert(rows, { onConflict, defaultToNull: false });
  if (error) {
    if (/extras/i.test(error.message)) {
      const stripped = rows.map(({ extras: _extras, ...rest }) => rest);
      const retry = await serviceClient().from(table).upsert(stripped, { onConflict, defaultToNull: false });
      if (retry.error) throw new StorageError(`Could not save ${table}: ${retry.error.message}`, "unavailable", { cause: retry.error });
      return;
    }
    throw new StorageError(`Could not save ${table}: ${error.message}`, "unavailable", { cause: error });
  }
}

async function ensureRulePack() {
  const pack = SYNTHETIC_RULE_PACK;
  const { error } = await serviceClient().from("rule_packs").upsert(
    {
      id: pack.id,
      label: pack.label,
      status: pack.status,
      effective_from: pack.effectiveFrom,
      currency: pack.currency,
      base_hourly_cents: pack.baseHourlyCents,
      penalty_bps_by_weekday: pack.penaltyBpsByWeekday,
      weekly_ordinary_minutes: pack.weeklyOrdinaryMinutes,
      overtime_multiplier_bps: pack.overtimeMultiplierBps,
      withholding_bps: pack.withholdingBps,
      super_bps: pack.superBps,
      provenance: pack.provenance,
    },
    { onConflict: "id" },
  );
  if (error && !/duplicate|conflict/i.test(error.message)) {
    throw new StorageError(`Could not save payroll rule pack: ${error.message}`, "unavailable", { cause: error });
  }
}

export async function persistLivePayrollState(state: DemoState, orgIds: string[]) {
  await ensureRulePack();
  const inOrg = <T extends { orgId: string }>(rows: T[] | undefined) => (rows ?? []).filter((row) => orgIds.includes(row.orgId));

  await upsertRows("employees", inOrg(state.employees).map(employeeRow));
  // Shifts before assignments and timesheets, which point at them.
  const liveShifts = inOrg(state.shiftDemands);
  await upsertRows("shift_demands", changedRows(state, "s", liveShifts.map((x) => snakeRow(x as unknown as Record<string, unknown>, SHIFT_COLUMNS))));
  const removed = [...(loadedRoster.get(state) ?? [])].filter((id) => !liveShifts.some((x) => x.id === id));
  if (removed.length) {
    const { error } = await serviceClient().from("shift_demands").delete().in("id", removed).in("org_id", orgIds);
    if (error) throw new StorageError(`Could not delete shifts: ${error.message}`, "unavailable", { cause: error });
  }
  const liveShiftIds = new Set(liveShifts.map((x) => x.id));
  await upsertRows(
    "shift_assignments",
    changedRows(
      state,
      "a",
      inOrg(state.shiftAssignments)
        .filter((a) => liveShiftIds.has(a.shiftId))
        .map((a) => snakeRow(a as unknown as Record<string, unknown>, ASSIGNMENT_COLUMNS)),
    ),
  );
  await upsertRows(
    "timesheets",
    inOrg(state.timesheets).map((t) => ({
      id: t.id,
      org_id: t.orgId,
      employee_id: t.employeeId,
      shift_id: t.shiftId ?? null,
      assignment_id: t.assignmentId ?? null,
      source: t.source ?? null,
      earnings_rate: t.earningsRate ?? null,
      workplace_label: t.workplaceLabel,
      role_title: t.roleTitle,
      timezone: t.timezone,
      starts_at: t.startsAt,
      ends_at: t.endsAt,
      breaks: t.breaks ?? [],
      status: t.status,
      revision: t.revision,
      submitted_by: t.submittedBy ?? null,
      approved_by: t.approvedBy ?? null,
      return_reason: t.returnReason ?? null,
      unpaid_break_minutes: t.unpaidBreakMinutes ?? null,
      unrostered: t.unrostered ?? false,
      reserved_by_pay_run_id: t.reservedByPayRunId ?? null,
      consumed_by_pay_run_id: t.consumedByPayRunId ?? null,
      version: t.version,
      created_at: t.createdAt,
      updated_at: t.updatedAt,
    })),
  );
  await upsertRows("payroll_profiles", inOrg(state.payrollProfiles).map(profileRow), "employee_id");
  await upsertRows(
    "pay_schedules",
    inOrg(state.paySchedules).map((s) => ({
      id: s.id,
      org_id: s.orgId,
      label: s.label,
      frequency: s.frequency,
      pay_day: s.payDay,
      extras: { periodAnchor: s.periodAnchor, paymentAnchor: s.paymentAnchor },
    })),
  );
  await upsertRows(
    "pay_runs",
    inOrg(state.payRuns).map((r) => ({
      id: r.id,
      org_id: r.orgId,
      pay_schedule_id: r.payScheduleId ?? null,
      period_starts_at: r.periodStartsAt.length <= 10 ? `${r.periodStartsAt}T00:00:00.000Z` : r.periodStartsAt,
      period_ends_at: r.periodEndsAt.length <= 10 ? `${r.periodEndsAt}T00:00:00.000Z` : r.periodEndsAt,
      pay_date: r.payDate.slice(0, 10),
      status: r.status,
      synthetic: true,
      rule_pack_id: r.rulePackId || SYNTHETIC_RULE_PACK.id,
      input_snapshot: r.inputSnapshot ?? [],
      input_fingerprints: r.inputFingerprints ?? {},
      lines_by_employee: r.linesByEmployee ?? [],
      totals: r.totals ?? { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 },
      approved_by: r.approvedBy ?? null,
      version: r.version,
      created_at: r.createdAt,
      updated_at: r.updatedAt,
      extras: { unscheduled: r.unscheduled, createdBy: r.createdBy, superPayment: r.superPayment },
    })),
  );
  await upsertRows(
    "payslips",
    inOrg(state.payslips).map((p) => ({
      id: p.id,
      org_id: p.orgId,
      pay_run_id: p.payRunId,
      employee_id: p.employeeId,
      synthetic: true,
      lines: p.lines ?? [],
      gross_cents: p.grossCents,
      tax_cents: p.taxCents,
      super_cents: p.superCents,
      net_cents: p.netCents,
      created_at: p.createdAt,
    })),
  );
  await upsertRows(
    "aba_exports",
    inOrg(state.abaExports).map((a) => ({
      id: a.id,
      org_id: a.orgId,
      pay_run_id: a.payRunId,
      content_hash: a.contentHash,
      total_cents: a.totalCents,
      record_count: a.recordCount,
      actor_id: a.actorId || null,
      downloads: a.downloads ?? [],
      external_status: a.externalStatus,
      created_at: a.createdAt,
    })),
  );
  await upsertRows(
    "employment_invitations",
    inOrg(state.employmentInvitations).map((inv) => ({
      id: inv.id,
      org_id: inv.orgId,
      candidate_id: inv.candidateId,
      job_id: inv.jobId ?? null,
      workplace_id: inv.workplaceId ?? null,
      role_title: inv.roleTitle,
      message: inv.message,
      status: inv.status,
      sent_by: inv.sentBy,
      expires_at: inv.expiresAt ?? new Date(Date.now() + 14 * 86_400_000).toISOString(),
      responded_at: inv.respondedAt ?? null,
      employment_id: inv.employmentId ?? null,
      version: inv.version,
      created_at: inv.createdAt,
    })),
  );
  await upsertRows(
    "onboarding_tasks",
    inOrg(state.onboardingTasks).map((task) => ({
      id: task.id,
      org_id: task.orgId,
      employee_id: task.employeeId,
      kind: task.kind,
      label: task.label,
      status: task.status,
      provenance: task.provenance,
      created_at: task.updatedAt,
      updated_at: task.updatedAt,
    })),
  );

  for (const org of state.organisations.filter((o) => orgIds.includes(o.id))) {
    // Clock-in tablets and "what staff see" are saved on their own (src/server/clock-kiosk.ts,
    // src/server/actions/staff-app.ts): keep what's in the database so a request that
    // loaded older settings can't put back old values.
    const { data: current } = await serviceClient().from("organisations").select("settings").eq("id", org.id).maybeSingle();
    const kiosk = (current?.settings as { clockKiosk?: unknown } | null)?.clockKiosk;
    const staffInfo = (current?.settings as { staffInfo?: unknown } | null)?.staffInfo;
    const settings = { ...org.settings, clockKiosk: kiosk === undefined ? undefined : kiosk, staffInfo: staffInfo === undefined ? undefined : staffInfo } as typeof org.settings;
    const { error } = await serviceClient().from("organisations").update({ settings }).eq("id", org.id);
    if (error) throw new StorageError(`Could not save organisation settings: ${error.message}`, "unavailable", { cause: error });
  }
}

async function orgIdsForSession(): Promise<{ orgIds: string[]; user?: User }> {
  const session = await getSessionUser();
  if (!session) return { orgIds: [] };
  const sb = serviceClient();
  const [{ data: members }, { data: employments }] = await Promise.all([
    sb.from("org_members").select("org_id").eq("user_id", session.user.id),
    sb.from("employees").select("org_id").eq("user_id", session.user.id),
  ]);
  const orgIds = [...new Set([...(members ?? []).map((r) => String((r as { org_id: string }).org_id)), ...(employments ?? []).map((r) => String((r as { org_id: string }).org_id))])];
  if (session.activeOrgId && !orgIds.includes(session.activeOrgId) && orgIds.length === 0) orgIds.push(session.activeOrgId);
  return { orgIds, user: session.user };
}

/** Demo pages keep using the local store. Live pages load this organisation from Supabase. */
export async function payrollWorkspace(org: Organisation, user?: User): Promise<DemoState> {
  if (dataMode() === "demo") {
    const { db } = await import("@/server/demo/store");
    const { wf } = await import("@/server/services/workforce");
    return wf(db());
  }
  const existing = livePayrollStore();
  if (existing) return existing;
  return loadLivePayrollState([org.id], user);
}

/**
 * Lets existing payroll actions keep calling wf()/commit() on the live site.
 * The in-memory snapshot is loaded from Supabase and written back after a change.
 */
export async function withLivePayrollSession<T>(fn: () => Promise<T> | T): Promise<T> {
  if (dataMode() !== "supabase") return fn();
  if (livePayrollAls.getStore()) return fn();
  const { orgIds, user } = await orgIdsForSession();
  // No team yet (e.g. a new applicant): an empty team, never the demo store.
  if (!orgIds.length) return livePayrollAls.run({ state: emptyLiveState(), dirty: false, orgIds: [] }, async () => fn());
  const state = await loadLivePayrollState(orgIds, user);
  return livePayrollAls.run({ state, dirty: false, orgIds }, async () => {
    const result = await fn();
    const holder = livePayrollAls.getStore();
    if (holder?.dirty) await persistLivePayrollState(holder.state, holder.orgIds);
    return result;
  });
}
