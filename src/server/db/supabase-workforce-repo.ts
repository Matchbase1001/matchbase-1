import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AttendanceCorrection,
  AttendanceEvent,
  Employee,
  ExtraHoursRequest,
  OffboardingCase,
  ScheduledWorkforceJob,
  ShiftAssignment,
  ShiftDemand,
  ShiftSwapRequest,
  Timesheet,
} from "@/lib/domain/workforce";
import {
  contractToRow,
  mapContractRow,
  mapOfferRow,
  mapOnboardingTaskRow,
  mapPayrollProfileRow,
  offerToRow,
  onboardingTaskToRow,
  payrollProfileToRow,
} from "@/lib/workforce/offer-map";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { StorageError } from "./errors";
import type {
  ListAttendanceCorrectionsOpts,
  ListAttendanceEventsOpts,
  ListExtraHoursRequestsOpts,
  ListOffboardingCasesOpts,
  ListShiftAssignmentsOpts,
  ListShiftDemandsOpts,
  ListShiftSwapRequestsOpts,
  ListTimesheetsOpts,
  VersionedWriteOpts,
  WorkforceRepo,
} from "./workforce-repo";

export type SupabaseWorkforceRepoOptions = {
  /** Prefer service-role only for trusted server paths that already authorised the request. */
  useServiceRole?: boolean;
};

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function toSnakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function rowToCamel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  return out as T;
}

function pickSnake(obj: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const camel of keys) {
    if (obj[camel] === undefined) continue;
    out[toSnakeKey(camel)] = obj[camel];
  }
  return out;
}

function mapUnavailable(err: { message?: string; code?: string } | null, action: string): never {
  throw new StorageError(`Supabase ${action} failed: ${err?.message ?? "unknown error"}`, "unavailable", { cause: err });
}

function mapForbidden(err: { message?: string } | null, action: string): never {
  throw new StorageError(`Supabase ${action} forbidden: ${err?.message ?? "RLS denied"}`, "forbidden", { cause: err });
}

function throwFromPostgrest(err: { message?: string; code?: string } | null, action: string): never {
  if (err?.code === "42501" || /permission|rls|policy/i.test(err?.message ?? "")) mapForbidden(err, action);
  mapUnavailable(err, action);
}

const EMPLOYEE_COLUMNS = [
  "id",
  "orgId",
  "userId",
  "candidateId",
  "sourceOfferId",
  "sourceApplicationId",
  "sourceInvitationId",
  "fullName",
  "email",
  "payrollIds",
  "claimByEmail",
  "workplaceIds",
  "roleTitle",
  "skills",
  "qualifications",
  "employmentTypes",
  "startDate",
  "endDate",
  "terminationReason",
  "hourlyRateCents",
  "payArrangement",
  "salaryCentsWeekly",
  "status",
  "availability",
  "availabilitySubmittedAt",
  "leave",
  "maxWeeklyHours",
  "conditions",
  "instrumentConfirmation",
  "contractPolicy",
  "classificationChanges",
  "rulesVerified",
  "version",
  "createdAt",
  "updatedAt",
] as const;

const SHIFT_DEMAND_COLUMNS = [
  "id",
  "orgId",
  "workplaceId",
  "workplaceLabel",
  "roleTitle",
  "requiredSkills",
  "preferredSkills",
  "requiredQualifications",
  "startsAt",
  "endsAt",
  "timezone",
  "requiredHeadcount",
  "breaks",
  "status",
  "revision",
  "createdBy",
  "createdAt",
  "updatedAt",
] as const;

const SHIFT_ASSIGNMENT_COLUMNS = [
  "id",
  "orgId",
  "shiftId",
  "employeeId",
  "startsAt",
  "endsAt",
  "status",
  "version",
  "plannedBreaks",
  "breakPlanNote",
  "createdAt",
  "updatedAt",
] as const;

const TIMESHEET_COLUMNS = [
  "id",
  "orgId",
  "employeeId",
  "shiftId",
  "assignmentId",
  "source",
  "earningsRate",
  "workplaceLabel",
  "roleTitle",
  "timezone",
  "startsAt",
  "endsAt",
  "breaks",
  "status",
  "revision",
  "submittedBy",
  "approvedBy",
  "returnReason",
  "unpaidBreakMinutes",
  "unrostered",
  "reservedByPayRunId",
  "consumedByPayRunId",
  "correctsTimesheetId",
  "attendanceEventIds",
  "version",
  "createdAt",
  "updatedAt",
] as const;

const ATTENDANCE_CORRECTION_COLUMNS = [
  "id",
  "orgId",
  "employeeId",
  "reason",
  "proposedStartsAt",
  "proposedEndsAt",
  "relatedEventIds",
  "relatedTimesheetId",
  "status",
  "requestedBy",
  "reviewedBy",
  "reviewReason",
  "createdAt",
  "updatedAt",
] as const;

const OFFBOARDING_COLUMNS = [
  "id",
  "orgId",
  "employeeId",
  "status",
  "effectiveEndDate",
  "reason",
  "futureShiftsDisposition",
  "pendingRequestsNote",
  "outstandingTimeNote",
  "documentsNote",
  "finalPayReviewNote",
  "accessRevocationConfirmed",
  "retainOrgMembership",
  "accessRevocationResult",
  "executionProgress",
  "checklist",
  "startedBy",
  "executedAt",
  "executedBy",
  "scheduledJobId",
  "version",
  "createdAt",
  "updatedAt",
] as const;

const SHIFT_SWAP_COLUMNS = [
  "id",
  "orgId",
  "assignmentId",
  "shiftId",
  "fromEmployeeId",
  "toEmployeeId",
  "note",
  "status",
  "fromAssignmentVersion",
  "respondedAt",
  "decidedBy",
  "decidedAt",
  "expiresAt",
  "resultingAssignmentId",
  "version",
  "createdAt",
  "updatedAt",
] as const;

const EXTRA_HOURS_COLUMNS = [
  "id",
  "orgId",
  "employeeId",
  "shiftId",
  "status",
  "note",
  "decidedBy",
  "createdAt",
  "updatedAt",
] as const;

const SCHEDULED_JOB_COLUMNS = [
  "id",
  "orgId",
  "kind",
  "payload",
  "runAfter",
  "status",
  "attempts",
  "lastError",
  "nextAttemptAt",
  "leaseExpiresAt",
  "idempotencyKey",
  "createdAt",
  "updatedAt",
] as const;

function scheduledJobFromRow(row: Record<string, unknown>): ScheduledWorkforceJob {
  return rowToCamel<ScheduledWorkforceJob>(row);
}

/** Job runner / post-auth trusted writes — table has no authenticated write policies. */
function jobsClient(): SupabaseClient {
  try {
    return serviceClient();
  } catch (err) {
    throw new StorageError(
      err instanceof Error ? err.message : "Supabase service client is unavailable",
      "unavailable",
      { cause: err },
    );
  }
}

/** Domain assignmentId ↔ DB shift_assignment_id; breakPaid/recordedBy as columns (+ metadata fallback). */
function attendanceToRow(event: AttendanceEvent): Record<string, unknown> {
  const assignmentId = event.assignmentId ?? event.shiftAssignmentId;
  const metadata: Record<string, unknown> = { ...(event.metadata ?? {}) };
  if (event.breakPaid !== undefined && !("break_paid" in metadata) && !("breakPaid" in metadata)) {
    metadata.breakPaid = event.breakPaid;
  }
  if (event.recordedBy !== undefined && !("recorded_by" in metadata) && !("recordedBy" in metadata)) {
    metadata.recordedBy = event.recordedBy;
  }
  return {
    id: event.id,
    org_id: event.orgId,
    employee_id: event.employeeId,
    kind: event.kind,
    client_op_id: event.clientOpId,
    device_at: event.deviceAt,
    server_received_at: event.serverReceivedAt,
    workplace_id: event.workplaceId,
    shift_assignment_id: assignmentId ?? null,
    break_paid: event.breakPaid ?? null,
    recorded_by: event.recordedBy ?? null,
    metadata,
    created_at: event.createdAt,
  };
}

function attendanceFromRow(row: Record<string, unknown>): AttendanceEvent {
  const camel = rowToCamel<AttendanceEvent & { shiftAssignmentId?: string }>(row);
  const meta = (camel.metadata ?? {}) as Record<string, unknown>;
  const assignmentId =
    camel.assignmentId ??
    camel.shiftAssignmentId ??
    (typeof meta.assignmentId === "string" ? meta.assignmentId : undefined);
  const breakPaid =
    camel.breakPaid ??
    (typeof meta.breakPaid === "boolean"
      ? meta.breakPaid
      : typeof meta.break_paid === "boolean"
        ? meta.break_paid
        : undefined);
  const recordedBy =
    camel.recordedBy ??
    (typeof meta.recordedBy === "string"
      ? meta.recordedBy
      : typeof meta.recorded_by === "string"
        ? meta.recorded_by
        : undefined);
  return {
    ...camel,
    assignmentId,
    shiftAssignmentId: camel.shiftAssignmentId ?? assignmentId,
    breakPaid,
    recordedBy,
  };
}

function correctionFromRow(row: Record<string, unknown>): AttendanceCorrection {
  const camel = rowToCamel<
    AttendanceCorrection & {
      /** Legacy column names before domain-alignment migration. */
      timesheetId?: string;
      actorUserId?: string;
      reviewerUserId?: string;
      targetEventId?: string;
    }
  >(row);
  const relatedEventIds = Array.isArray(camel.relatedEventIds)
    ? camel.relatedEventIds.map(String)
    : camel.targetEventId
      ? [String(camel.targetEventId)]
      : undefined;
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    employeeId: String(camel.employeeId),
    reason: String(camel.reason ?? ""),
    proposedStartsAt: camel.proposedStartsAt ?? undefined,
    proposedEndsAt: camel.proposedEndsAt ?? undefined,
    relatedEventIds,
    relatedTimesheetId: camel.relatedTimesheetId ?? camel.timesheetId ?? undefined,
    status: camel.status,
    requestedBy: String(camel.requestedBy ?? camel.actorUserId ?? ""),
    reviewedBy: camel.reviewedBy ?? camel.reviewerUserId ?? undefined,
    reviewReason: camel.reviewReason ?? undefined,
    createdAt: String(camel.createdAt),
    updatedAt: String(camel.updatedAt),
  };
}

function offboardingFromRow(row: Record<string, unknown>): OffboardingCase {
  const camel = rowToCamel<OffboardingCase & { createdBy?: string }>(row);
  return {
    ...camel,
    futureShiftsDisposition: camel.futureShiftsDisposition ?? "withdraw_future",
    checklist: (camel.checklist && !Array.isArray(camel.checklist) ? camel.checklist : {}) as OffboardingCase["checklist"],
    startedBy: camel.startedBy ?? camel.createdBy ?? "",
    version: camel.version ?? 1,
  };
}

function swapFromRow(row: Record<string, unknown>): ShiftSwapRequest {
  const camel = rowToCamel<
    ShiftSwapRequest & {
      fromAssignmentId?: string;
      reason?: string;
      approvedBy?: string;
    }
  >(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    assignmentId: String(camel.assignmentId ?? camel.fromAssignmentId ?? ""),
    shiftId: String(camel.shiftId ?? ""),
    fromEmployeeId: String(camel.fromEmployeeId ?? ""),
    toEmployeeId: camel.toEmployeeId ?? undefined,
    note: camel.note ?? camel.reason ?? undefined,
    status: camel.status,
    fromAssignmentVersion: Number(camel.fromAssignmentVersion ?? 1),
    respondedAt: camel.respondedAt ?? undefined,
    decidedBy: camel.decidedBy ?? camel.approvedBy ?? undefined,
    decidedAt: camel.decidedAt ?? undefined,
    expiresAt: camel.expiresAt ?? undefined,
    resultingAssignmentId: camel.resultingAssignmentId ?? undefined,
    version: Number(camel.version ?? 1),
    createdAt: String(camel.createdAt),
    updatedAt: String(camel.updatedAt),
  };
}

function extraHoursFromRow(row: Record<string, unknown>): ExtraHoursRequest {
  const camel = rowToCamel<ExtraHoursRequest>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    employeeId: String(camel.employeeId),
    shiftId: String(camel.shiftId),
    status: camel.status,
    note: camel.note ?? undefined,
    decidedBy: camel.decidedBy ?? undefined,
    createdAt: String(camel.createdAt),
    updatedAt: String(camel.updatedAt),
  };
}

function assignmentToRpcPayload(assignment: ShiftAssignment): Record<string, unknown> {
  return {
    id: assignment.id,
    starts_at: assignment.startsAt,
    ends_at: assignment.endsAt,
    status: assignment.status,
    version: assignment.version,
    planned_breaks: assignment.plannedBreaks ?? [],
    break_plan_note: assignment.breakPlanNote ?? null,
    created_at: assignment.createdAt,
    updated_at: assignment.updatedAt,
  };
}

async function client(useServiceRole: boolean): Promise<SupabaseClient> {
  try {
    return useServiceRole ? serviceClient() : await userClient();
  } catch (err) {
    throw new StorageError(
      err instanceof Error ? err.message : "Supabase client is unavailable",
      "unavailable",
      { cause: err },
    );
  }
}

async function optimisticUpsert<T extends { id: string; orgId: string }>(
  sb: SupabaseClient,
  table: string,
  row: Record<string, unknown>,
  entity: T,
  versionColumn: "version" | "revision",
  opts: VersionedWriteOpts | undefined,
  label: string,
  mapRow: (data: Record<string, unknown>) => T = (data) => rowToCamel<T>(data),
): Promise<T> {
  if (opts?.expectedVersion !== undefined) {
    const { data, error } = await sb
      .from(table)
      .update(row)
      .eq("id", entity.id)
      .eq("org_id", entity.orgId)
      .eq(versionColumn, opts.expectedVersion)
      .select("*")
      .maybeSingle();
    if (error) throwFromPostgrest(error, `update ${table}`);
    if (!data) {
      throw new StorageError(`${label} changed since you loaded it (version conflict).`, "conflict");
    }
    return mapRow(data as Record<string, unknown>);
  }

  const { data, error } = await sb.from(table).upsert(row, { onConflict: "id" }).select("*").single();
  if (error) throwFromPostgrest(error, `upsert ${table}`);
  return mapRow(data as Record<string, unknown>);
}

export function createSupabaseWorkforceRepo(options: SupabaseWorkforceRepoOptions = {}): WorkforceRepo {
  const useServiceRole = options.useServiceRole === true;

  return {
    async listEmployees(orgId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("employees").select("*").eq("org_id", orgId);
      if (error) throwFromPostgrest(error, "list employees");
      return (data ?? []).map((row) => rowToCamel<Employee>(row as Record<string, unknown>));
    },

    async getEmployee(orgId, employeeId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("employees").select("*").eq("org_id", orgId).eq("id", employeeId).maybeSingle();
      if (error) throwFromPostgrest(error, "get employee");
      return data ? rowToCamel<Employee>(data as Record<string, unknown>) : null;
    },

    async upsertEmployee(employee, opts) {
      const sb = await client(useServiceRole);
      const row = pickSnake(employee as unknown as Record<string, unknown>, EMPLOYEE_COLUMNS);
      return optimisticUpsert(sb, "employees", row, employee, "version", opts, "Employee");
    },

    async listActiveEmployeesForPayroll(orgId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("employees")
        .select("*")
        .eq("org_id", orgId)
        .or("status.eq.active,and(status.eq.ended,end_date.not.is.null)");
      if (error) throwFromPostgrest(error, "list active employees");
      return (data ?? []).map((row) => rowToCamel<Employee>(row as Record<string, unknown>));
    },

    async listShiftDemands(orgId, opts?: ListShiftDemandsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("shift_demands").select("*").eq("org_id", orgId);
      if (opts?.workplaceId) q = q.eq("workplace_id", opts.workplaceId);
      if (opts?.from) q = q.gte("starts_at", `${opts.from}T00:00:00.000Z`);
      if (opts?.to) q = q.lte("starts_at", `${opts.to}T23:59:59.999Z`);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list shift_demands");
      return (data ?? []).map((row) => rowToCamel<ShiftDemand>(row as Record<string, unknown>));
    },

    async getShiftDemand(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("shift_demands").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
      if (error) throwFromPostgrest(error, "get shift_demand");
      return data ? rowToCamel<ShiftDemand>(data as Record<string, unknown>) : null;
    },

    async upsertShiftDemand(demand, opts) {
      const sb = await client(useServiceRole);
      const row = pickSnake(demand as unknown as Record<string, unknown>, SHIFT_DEMAND_COLUMNS);
      return optimisticUpsert(sb, "shift_demands", row, demand, "revision", opts, "Shift");
    },

    async listShiftAssignments(orgId, opts?: ListShiftAssignmentsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("shift_assignments").select("*").eq("org_id", orgId);
      if (opts?.shiftId) q = q.eq("shift_id", opts.shiftId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list shift_assignments");
      return (data ?? []).map((row) => rowToCamel<ShiftAssignment>(row as Record<string, unknown>));
    },

    async getShiftAssignment(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("shift_assignments").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
      if (error) throwFromPostgrest(error, "get shift_assignment");
      return data ? rowToCamel<ShiftAssignment>(data as Record<string, unknown>) : null;
    },

    async upsertShiftAssignment(assignment, opts) {
      const sb = await client(useServiceRole);
      const row = pickSnake(assignment as unknown as Record<string, unknown>, SHIFT_ASSIGNMENT_COLUMNS);
      return optimisticUpsert(sb, "shift_assignments", row, assignment, "version", opts, "Assignment");
    },

    async listTimesheets(orgId, opts?: ListTimesheetsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("timesheets").select("*").eq("org_id", orgId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list timesheets");
      return (data ?? []).map((row) => rowToCamel<Timesheet>(row as Record<string, unknown>));
    },

    async getTimesheet(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("timesheets").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
      if (error) throwFromPostgrest(error, "get timesheet");
      return data ? rowToCamel<Timesheet>(data as Record<string, unknown>) : null;
    },

    async upsertTimesheet(timesheet, opts) {
      const sb = await client(useServiceRole);
      const row = pickSnake(timesheet as unknown as Record<string, unknown>, TIMESHEET_COLUMNS);
      return optimisticUpsert(sb, "timesheets", row, timesheet, "version", opts, "Timesheet");
    },

    async listAttendanceEvents(orgId, opts?: ListAttendanceEventsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("attendance_events").select("*").eq("org_id", orgId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list attendance_events");
      return (data ?? []).map((row) => attendanceFromRow(row as Record<string, unknown>));
    },

    async insertAttendanceEvent(event) {
      const sb = await client(useServiceRole);
      const row = attendanceToRow(event);
      const { data, error } = await sb
        .from("attendance_events")
        .upsert(row, { onConflict: "org_id,client_op_id", ignoreDuplicates: true })
        .select("*")
        .maybeSingle();
      if (error) throwFromPostgrest(error, "insert attendance_event");
      if (data) return attendanceFromRow(data as Record<string, unknown>);

      const existing = await sb
        .from("attendance_events")
        .select("*")
        .eq("org_id", event.orgId)
        .eq("client_op_id", event.clientOpId)
        .maybeSingle();
      if (existing.error) throwFromPostgrest(existing.error, "read attendance_event");
      if (!existing.data) {
        throw new StorageError("Attendance event insert did not return a row.", "unavailable");
      }
      return attendanceFromRow(existing.data as Record<string, unknown>);
    },

    async listAttendanceCorrections(orgId, opts?: ListAttendanceCorrectionsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("attendance_corrections").select("*").eq("org_id", orgId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      if (opts?.status) {
        const statuses = Array.isArray(opts.status) ? opts.status : [opts.status];
        q = q.in("status", statuses);
      }
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list attendance_corrections");
      return (data ?? []).map((row) => correctionFromRow(row as Record<string, unknown>));
    },

    async getAttendanceCorrection(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("attendance_corrections")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", id)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get attendance_correction");
      return data ? correctionFromRow(data as Record<string, unknown>) : null;
    },

    async insertAttendanceCorrection(correction) {
      const sb = await client(useServiceRole);
      const row = pickSnake(correction as unknown as Record<string, unknown>, ATTENDANCE_CORRECTION_COLUMNS);
      if (!row.related_event_ids) row.related_event_ids = correction.relatedEventIds ?? [];
      const { data, error } = await sb
        .from("attendance_corrections")
        .upsert(row, { onConflict: "id", ignoreDuplicates: true })
        .select("*")
        .maybeSingle();
      if (error) throwFromPostgrest(error, "insert attendance_correction");
      if (data) return correctionFromRow(data as Record<string, unknown>);

      const existing = await sb
        .from("attendance_corrections")
        .select("*")
        .eq("id", correction.id)
        .eq("org_id", correction.orgId)
        .maybeSingle();
      if (existing.error) throwFromPostgrest(existing.error, "read attendance_correction");
      if (!existing.data) {
        throw new StorageError("Attendance correction insert did not return a row.", "unavailable");
      }
      return correctionFromRow(existing.data as Record<string, unknown>);
    },

    async upsertAttendanceCorrection(correction) {
      const sb = await client(useServiceRole);
      const row = pickSnake(correction as unknown as Record<string, unknown>, ATTENDANCE_CORRECTION_COLUMNS);
      if (!row.related_event_ids) row.related_event_ids = correction.relatedEventIds ?? [];
      const { data, error } = await sb.from("attendance_corrections").upsert(row, { onConflict: "id" }).select("*").single();
      if (error) throwFromPostgrest(error, "upsert attendance_correction");
      return correctionFromRow(data as Record<string, unknown>);
    },

    async markPayRunNeedsRecalculation(orgId, payRunId, at) {
      // pay_runs has org-member SELECT only — no authenticated UPDATE policy.
      // Trusted post-auth side effect after attendance merge authorised the actor.
      const sb = jobsClient();
      const { data: existing, error: readError } = await sb
        .from("pay_runs")
        .select("id, status, version")
        .eq("id", payRunId)
        .eq("org_id", orgId)
        .maybeSingle();
      if (readError) throwFromPostgrest(readError, "read pay_run for invalidation");
      if (!existing) return false;
      const status = String((existing as { status: string }).status);
      if (status === "needs_recalculation") return true;
      if (status !== "draft" && status !== "calculated" && status !== "approved") return false;
      const version = Number((existing as { version?: number }).version ?? 1);
      const { data, error } = await sb
        .from("pay_runs")
        .update({
          status: "needs_recalculation",
          updated_at: at,
          version: version + 1,
        })
        .eq("id", payRunId)
        .eq("org_id", orgId)
        .eq("version", version)
        .in("status", ["draft", "calculated", "approved"])
        .select("id")
        .maybeSingle();
      if (error) throwFromPostgrest(error, "mark pay_run needs_recalculation");
      if (data) return true;
      // Lost race — re-check whether another writer already invalidated.
      const { data: again, error: againError } = await sb
        .from("pay_runs")
        .select("status")
        .eq("id", payRunId)
        .eq("org_id", orgId)
        .maybeSingle();
      if (againError) throwFromPostgrest(againError, "re-read pay_run after invalidation race");
      return again ? String((again as { status: string }).status) === "needs_recalculation" : false;
    },

    async listOffboardingCases(orgId, opts?: ListOffboardingCasesOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("offboarding_cases").select("*").eq("org_id", orgId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      if (opts?.status) {
        const statuses = Array.isArray(opts.status) ? opts.status : [opts.status];
        q = q.in("status", statuses);
      }
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list offboarding_cases");
      return (data ?? []).map((row) => offboardingFromRow(row as Record<string, unknown>));
    },

    async getOffboardingCase(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("offboarding_cases").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
      if (error) throwFromPostgrest(error, "get offboarding_case");
      return data ? offboardingFromRow(data as Record<string, unknown>) : null;
    },

    async upsertOffboardingCase(case_, opts) {
      const sb = await client(useServiceRole);
      const row = pickSnake(case_ as unknown as Record<string, unknown>, OFFBOARDING_COLUMNS);
      // Keep legacy created_by in sync when present.
      if (case_.startedBy) row.created_by = case_.startedBy;
      return optimisticUpsert(
        sb,
        "offboarding_cases",
        row,
        case_,
        "version",
        opts,
        "Offboarding case",
        offboardingFromRow,
      );
    },

    async listShiftSwapRequests(orgId, opts?: ListShiftSwapRequestsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("shift_swap_requests").select("*").eq("org_id", orgId);
      if (opts?.assignmentId) q = q.eq("assignment_id", opts.assignmentId);
      if (opts?.shiftId) q = q.eq("shift_id", opts.shiftId);
      if (opts?.employeeId) q = q.eq("from_employee_id", opts.employeeId);
      if (opts?.status) {
        const statuses = Array.isArray(opts.status) ? opts.status : [opts.status];
        q = q.in("status", statuses);
      }
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list shift_swap_requests");
      let rows = (data ?? []).map((row) => swapFromRow(row as Record<string, unknown>));
      if (opts?.partyEmployeeId) {
        const party = opts.partyEmployeeId;
        rows = rows.filter((r) => r.fromEmployeeId === party || r.toEmployeeId === party);
      }
      return rows;
    },

    async getShiftSwapRequest(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("shift_swap_requests")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", id)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get shift_swap_request");
      return data ? swapFromRow(data as Record<string, unknown>) : null;
    },

    async insertShiftSwapRequest(swap) {
      const sb = await client(useServiceRole);
      const row = pickSnake(swap as unknown as Record<string, unknown>, SHIFT_SWAP_COLUMNS);
      const { data, error } = await sb
        .from("shift_swap_requests")
        .upsert(row, { onConflict: "id", ignoreDuplicates: true })
        .select("*")
        .maybeSingle();
      if (error) throwFromPostgrest(error, "insert shift_swap_request");
      if (data) return swapFromRow(data as Record<string, unknown>);
      const existing = await sb
        .from("shift_swap_requests")
        .select("*")
        .eq("id", swap.id)
        .eq("org_id", swap.orgId)
        .maybeSingle();
      if (existing.error) throwFromPostgrest(existing.error, "read shift_swap_request");
      if (!existing.data) throw new StorageError("Swap request insert did not return a row.", "unavailable");
      return swapFromRow(existing.data as Record<string, unknown>);
    },

    async upsertShiftSwapRequest(swap, opts) {
      const sb = await client(useServiceRole);
      const row = pickSnake(swap as unknown as Record<string, unknown>, SHIFT_SWAP_COLUMNS);
      return optimisticUpsert(sb, "shift_swap_requests", row, swap, "version", opts, "Swap request", swapFromRow);
    },

    async commitShiftSwapApproval(input) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.rpc("approve_shift_swap_atomic", {
        p_swap_id: input.swap.id,
        p_org_id: input.swap.orgId,
        p_actor_id: input.actorId,
        p_expected_swap_version: input.expectedSwapVersion,
        p_expected_assignment_version: input.expectedAssignmentVersion,
        p_new_assignment: input.newAssignment ? assignmentToRpcPayload(input.newAssignment) : null,
      });
      if (error) throwFromPostgrest(error, "approve_shift_swap_atomic");
      const payload = (data ?? {}) as {
        ok?: boolean;
        error?: string;
        code?: string;
        idempotent?: boolean;
        swap?: Record<string, unknown>;
        withdrawn_assignment?: Record<string, unknown>;
        new_assignment?: Record<string, unknown> | null;
      };
      if (!payload.ok) {
        if (payload.code === "conflict" || /version|changed/i.test(payload.error ?? "")) {
          throw new StorageError(payload.error ?? "Swap approve conflict.", "conflict");
        }
        throw new StorageError(payload.error ?? "Swap approve failed.", "unavailable");
      }
      return {
        swap: payload.swap ? swapFromRow(payload.swap) : input.swap,
        withdrawnAssignment: payload.withdrawn_assignment
          ? rowToCamel<ShiftAssignment>(payload.withdrawn_assignment)
          : input.withdrawnAssignment,
        newAssignment: payload.new_assignment
          ? rowToCamel<ShiftAssignment>(payload.new_assignment)
          : input.newAssignment,
        idempotent: payload.idempotent === true,
      };
    },

    async listExtraHoursRequests(orgId, opts?: ListExtraHoursRequestsOpts) {
      const sb = await client(useServiceRole);
      let q = sb.from("extra_hours_requests").select("*").eq("org_id", orgId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      if (opts?.shiftId) q = q.eq("shift_id", opts.shiftId);
      if (opts?.status) {
        const statuses = Array.isArray(opts.status) ? opts.status : [opts.status];
        q = q.in("status", statuses);
      }
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list extra_hours_requests");
      return (data ?? []).map((row) => extraHoursFromRow(row as Record<string, unknown>));
    },

    async getExtraHoursRequest(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("extra_hours_requests")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", id)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get extra_hours_request");
      return data ? extraHoursFromRow(data as Record<string, unknown>) : null;
    },

    async insertExtraHoursRequest(request) {
      const sb = await client(useServiceRole);
      const row = pickSnake(request as unknown as Record<string, unknown>, EXTRA_HOURS_COLUMNS);
      const { data, error } = await sb
        .from("extra_hours_requests")
        .upsert(row, { onConflict: "id", ignoreDuplicates: true })
        .select("*")
        .maybeSingle();
      if (error) throwFromPostgrest(error, "insert extra_hours_request");
      if (data) return extraHoursFromRow(data as Record<string, unknown>);
      const existing = await sb
        .from("extra_hours_requests")
        .select("*")
        .eq("id", request.id)
        .eq("org_id", request.orgId)
        .maybeSingle();
      if (existing.error) throwFromPostgrest(existing.error, "read extra_hours_request");
      if (!existing.data) throw new StorageError("Extra hours request insert did not return a row.", "unavailable");
      return extraHoursFromRow(existing.data as Record<string, unknown>);
    },

    async upsertExtraHoursRequest(request) {
      const sb = await client(useServiceRole);
      const row = pickSnake(request as unknown as Record<string, unknown>, EXTRA_HOURS_COLUMNS);
      const { data, error } = await sb.from("extra_hours_requests").upsert(row, { onConflict: "id" }).select("*").single();
      if (error) throwFromPostgrest(error, "upsert extra_hours_request");
      return extraHoursFromRow(data as Record<string, unknown>);
    },

    async commitExtraHoursDecision(input) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.rpc("decide_extra_hours_atomic", {
        p_request_id: input.request.id,
        p_org_id: input.request.orgId,
        p_actor_id: input.actorId,
        p_approve: input.approve,
        p_new_assignment: input.newAssignment ? assignmentToRpcPayload(input.newAssignment) : null,
      });
      if (error) throwFromPostgrest(error, "decide_extra_hours_atomic");
      const payload = (data ?? {}) as {
        ok?: boolean;
        error?: string;
        code?: string;
        idempotent?: boolean;
        request?: Record<string, unknown>;
        new_assignment?: Record<string, unknown> | null;
      };
      if (!payload.ok) {
        if (payload.code === "conflict" || /already been decided/i.test(payload.error ?? "")) {
          throw new StorageError(payload.error ?? "Extra hours decide conflict.", "conflict");
        }
        throw new StorageError(payload.error ?? "Extra hours decide failed.", "unavailable");
      }
      return {
        request: payload.request ? extraHoursFromRow(payload.request) : input.request,
        newAssignment: payload.new_assignment
          ? rowToCamel<ShiftAssignment>(payload.new_assignment)
          : input.newAssignment,
        idempotent: payload.idempotent === true,
      };
    },

    async revokeOrgMembership(orgId, userId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("org_members")
        .delete()
        .eq("org_id", orgId)
        .eq("user_id", userId)
        .select("id");
      if (error) throwFromPostgrest(error, "revoke org membership");
      return { revoked: (data?.length ?? 0) > 0 };
    },

    async findOrgMembership(orgId, userId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("org_members")
        .select("id, role")
        .eq("org_id", orgId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "find org membership");
      if (!data) return null;
      return { id: String((data as { id: string }).id), role: String((data as { role: string }).role) };
    },

    async countOrgOwners(orgId) {
      const sb = await client(useServiceRole);
      const { count, error } = await sb
        .from("org_members")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId)
        .eq("role", "owner");
      if (error) throwFromPostgrest(error, "count org owners");
      return count ?? 0;
    },

    async upsertScheduledJob(job) {
      const sb = jobsClient();
      const row = pickSnake(job as unknown as Record<string, unknown>, SCHEDULED_JOB_COLUMNS);
      const { data, error } = await sb.from("scheduled_workforce_jobs").upsert(row, { onConflict: "id" }).select("*").single();
      if (error) throwFromPostgrest(error, "upsert scheduled_workforce_jobs");
      return scheduledJobFromRow(data as Record<string, unknown>);
    },

    async getScheduledJob(orgId, id) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("scheduled_workforce_jobs")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", id)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get scheduled_workforce_jobs");
      return data ? scheduledJobFromRow(data as Record<string, unknown>) : null;
    },

    async getScheduledJobByIdempotencyKey(idempotencyKey) {
      const sb = jobsClient();
      const { data, error } = await sb
        .from("scheduled_workforce_jobs")
        .select("*")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get scheduled_workforce_jobs by key");
      return data ? scheduledJobFromRow(data as Record<string, unknown>) : null;
    },

    async listDueScheduledJobs(kind, asOf) {
      const sb = jobsClient();
      const { data, error } = await sb
        .from("scheduled_workforce_jobs")
        .select("*")
        .eq("kind", kind)
        .eq("status", "pending");
      if (error) throwFromPostgrest(error, "list due scheduled_workforce_jobs");
      const asOfMs = asOf.getTime();
      return (data ?? [])
        .map((row) => scheduledJobFromRow(row as Record<string, unknown>))
        .filter((j) => new Date(j.nextAttemptAt ?? j.runAfter).getTime() <= asOfMs);
    },

    async claimScheduledJob(id, asOf, leaseMs = 300_000) {
      const sb = jobsClient();
      const { data, error } = await sb.rpc("claim_scheduled_workforce_job", {
        p_id: id,
        p_as_of: asOf.toISOString(),
        p_lease_ms: leaseMs,
      });
      if (error) throwFromPostgrest(error, "claim scheduled_workforce_jobs");
      if (!data) return null;
      // rpc may return a row object or a one-element array depending on PostgREST version.
      const row = Array.isArray(data) ? data[0] : data;
      return row ? scheduledJobFromRow(row as Record<string, unknown>) : null;
    },

    async recoverExpiredScheduledJobLeases(kind, asOf, backoffMs = 60_000) {
      const sb = jobsClient();
      const { data, error } = await sb.rpc("recover_expired_scheduled_workforce_jobs", {
        p_kind: kind,
        p_as_of: asOf.toISOString(),
        p_backoff_ms: backoffMs,
      });
      if (error) throwFromPostgrest(error, "recover expired scheduled_workforce_jobs");
      return typeof data === "number" ? data : Number(data ?? 0);
    },

    async heartbeatScheduledJob(id, leaseExpiresAt) {
      const sb = jobsClient();
      const { error } = await sb
        .from("scheduled_workforce_jobs")
        .update({
          lease_expires_at: leaseExpiresAt.toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("status", "running");
      if (error) throwFromPostgrest(error, "heartbeat scheduled_workforce_jobs");
    },

    async updateScheduledJob(job) {
      const sb = jobsClient();
      const row = pickSnake(job as unknown as Record<string, unknown>, SCHEDULED_JOB_COLUMNS);
      const { data, error } = await sb
        .from("scheduled_workforce_jobs")
        .update(row)
        .eq("id", job.id)
        .select("*")
        .single();
      if (error) throwFromPostgrest(error, "update scheduled_workforce_jobs");
      return scheduledJobFromRow(data as Record<string, unknown>);
    },

    async listOffers(orgId, opts) {
      const sb = await client(useServiceRole);
      let q = sb.from("offers").select("*").eq("org_id", orgId);
      if (opts?.applicationId) q = q.eq("application_id", opts.applicationId);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list offers");
      return (data ?? []).map((r) => mapOfferRow(r as Record<string, unknown>));
    },
    async getOffer(orgId, offerId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("offers").select("*").eq("id", offerId).eq("org_id", orgId).maybeSingle();
      if (error) throwFromPostgrest(error, "get offer");
      return data ? mapOfferRow(data as Record<string, unknown>) : null;
    },
    async getOfferById(offerId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("offers").select("*").eq("id", offerId).maybeSingle();
      if (error) throwFromPostgrest(error, "get offer by id");
      return data ? mapOfferRow(data as Record<string, unknown>) : null;
    },
    async insertOffer(offer) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("offers").insert(offerToRow(offer)).select("*").single();
      if (error) throwFromPostgrest(error, "insert offer");
      return mapOfferRow(data as Record<string, unknown>);
    },
    async upsertOffer(offer) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("offers").upsert(offerToRow(offer), { onConflict: "id" }).select("*").single();
      if (error) throwFromPostgrest(error, "upsert offer");
      return mapOfferRow(data as Record<string, unknown>);
    },
    async withdrawIssuedOffersForApplication(orgId, applicationId, at) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("offers")
        .update({ status: "withdrawn", updated_at: at })
        .eq("org_id", orgId)
        .eq("application_id", applicationId)
        .eq("status", "issued")
        .select("id");
      if (error) throwFromPostgrest(error, "withdraw issued offers");
      return data?.length ?? 0;
    },

    async listContracts(orgId, opts) {
      const sb = await client(useServiceRole);
      let q = sb.from("contracts").select("*").eq("org_id", orgId);
      if (opts?.offerId) q = q.eq("offer_id", opts.offerId);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list contracts");
      return (data ?? []).map((r) => mapContractRow(r as Record<string, unknown>));
    },
    async getContract(orgId, contractId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("contracts").select("*").eq("id", contractId).eq("org_id", orgId).maybeSingle();
      if (error) throwFromPostgrest(error, "get contract");
      return data ? mapContractRow(data as Record<string, unknown>) : null;
    },
    async getContractById(contractId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("contracts").select("*").eq("id", contractId).maybeSingle();
      if (error) throwFromPostgrest(error, "get contract by id");
      return data ? mapContractRow(data as Record<string, unknown>) : null;
    },
    async insertContract(contract) {
      const sb = await client(useServiceRole);
      const { data: existing } = await sb
        .from("contracts")
        .select("*")
        .eq("offer_id", contract.offerId)
        .eq("offer_revision", contract.offerRevision)
        .neq("status", "revoked")
        .maybeSingle();
      if (existing) return { contract: mapContractRow(existing as Record<string, unknown>), created: false };
      const { data, error } = await sb.from("contracts").insert(contractToRow(contract)).select("*").single();
      if (error) {
        if (error.code === "23505") {
          const { data: again } = await sb
            .from("contracts")
            .select("*")
            .eq("offer_id", contract.offerId)
            .eq("offer_revision", contract.offerRevision)
            .neq("status", "revoked")
            .maybeSingle();
          if (again) return { contract: mapContractRow(again as Record<string, unknown>), created: false };
        }
        throwFromPostgrest(error, "insert contract");
      }
      return { contract: mapContractRow(data as Record<string, unknown>), created: true };
    },
    async upsertContract(contract) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("contracts").upsert(contractToRow(contract), { onConflict: "id" }).select("*").single();
      if (error) throwFromPostgrest(error, "upsert contract");
      return mapContractRow(data as Record<string, unknown>);
    },

    async listOnboardingTasks(orgId, opts) {
      const sb = await client(useServiceRole);
      let q = sb.from("onboarding_tasks").select("*").eq("org_id", orgId);
      if (opts?.employeeId) q = q.eq("employee_id", opts.employeeId);
      const { data, error } = await q;
      if (error) throwFromPostgrest(error, "list onboarding tasks");
      return (data ?? []).map((r) => mapOnboardingTaskRow(r as Record<string, unknown>));
    },
    async getOnboardingTask(orgId, taskId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb.from("onboarding_tasks").select("*").eq("id", taskId).eq("org_id", orgId).maybeSingle();
      if (error) throwFromPostgrest(error, "get onboarding task");
      return data ? mapOnboardingTaskRow(data as Record<string, unknown>) : null;
    },
    async upsertOnboardingTask(task) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("onboarding_tasks")
        .upsert(onboardingTaskToRow(task), { onConflict: "id" })
        .select("*")
        .single();
      if (error) throwFromPostgrest(error, "upsert onboarding task");
      return mapOnboardingTaskRow(data as Record<string, unknown>);
    },

    async getPayrollProfile(orgId, employeeId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("payroll_profiles")
        .select("*")
        .eq("org_id", orgId)
        .eq("employee_id", employeeId)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get payroll profile");
      return data ? mapPayrollProfileRow(data as Record<string, unknown>) : null;
    },
    async upsertPayrollProfile(profile) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("payroll_profiles")
        .upsert(payrollProfileToRow(profile), { onConflict: "employee_id" })
        .select("*")
        .single();
      if (error) throwFromPostgrest(error, "upsert payroll profile");
      return mapPayrollProfileRow(data as Record<string, unknown>);
    },

    async findEmployeeBySourceOffer(orgId, offerId) {
      const sb = await client(useServiceRole);
      const { data, error } = await sb
        .from("employees")
        .select("*")
        .eq("org_id", orgId)
        .eq("source_offer_id", offerId)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "find employee by source offer");
      return data ? rowToCamel<Employee>(data as Record<string, unknown>) : null;
    },

    async commitOnboardingFromOffer(input) {
      const sb = await client(useServiceRole);
      const existing = await this.findEmployeeBySourceOffer(input.employee.orgId, input.employee.sourceOfferId!);
      if (existing) {
        if (input.signedContractId) {
          await sb.from("contracts").update({ employee_id: existing.id }).eq("id", input.signedContractId);
        }
        return { employee: existing, idempotent: true };
      }

      const employee = await this.upsertEmployee(input.employee);
      if (input.mode === "create") {
        for (const task of input.tasks) {
          await this.upsertOnboardingTask({ ...task, employeeId: employee.id });
        }
        await this.upsertPayrollProfile({ ...input.payrollProfile, employeeId: employee.id });
      }
      if (input.signedContractId) {
        const { error } = await sb.from("contracts").update({ employee_id: employee.id }).eq("id", input.signedContractId);
        if (error) throwFromPostgrest(error, "attach contract to employee");
      }
      return { employee, idempotent: false };
    },
  };
}
export { attendanceFromRow, correctionFromRow };
export { rowToCamel };
