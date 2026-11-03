import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AttendanceEvent, Employee, ShiftAssignment, ShiftDemand, Timesheet } from "@/lib/domain/workforce";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { StorageError } from "./errors";
import type {
  ListAttendanceEventsOpts,
  ListShiftAssignmentsOpts,
  ListShiftDemandsOpts,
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
  "workplaceIds",
  "roleTitle",
  "skills",
  "qualifications",
  "employmentTypes",
  "startDate",
  "endDate",
  "hourlyRateCents",
  "status",
  "availability",
  "leave",
  "maxWeeklyHours",
  "conditions",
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
  "createdAt",
  "updatedAt",
] as const;

const TIMESHEET_COLUMNS = [
  "id",
  "orgId",
  "employeeId",
  "shiftId",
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
  "version",
  "createdAt",
  "updatedAt",
] as const;

const ATTENDANCE_COLUMNS = [
  "id",
  "orgId",
  "employeeId",
  "kind",
  "clientOpId",
  "deviceAt",
  "serverReceivedAt",
  "workplaceId",
  "shiftAssignmentId",
  "metadata",
  "createdAt",
] as const;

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
    return rowToCamel<T>(data as Record<string, unknown>);
  }

  const { data, error } = await sb.from(table).upsert(row, { onConflict: "id" }).select("*").single();
  if (error) throwFromPostgrest(error, `upsert ${table}`);
  return rowToCamel<T>(data as Record<string, unknown>);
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
      return (data ?? []).map((row) => rowToCamel<AttendanceEvent>(row as Record<string, unknown>));
    },

    async insertAttendanceEvent(event) {
      const sb = await client(useServiceRole);
      const row = pickSnake(event as unknown as Record<string, unknown>, ATTENDANCE_COLUMNS);
      const { data, error } = await sb
        .from("attendance_events")
        .upsert(row, { onConflict: "org_id,client_op_id", ignoreDuplicates: true })
        .select("*")
        .maybeSingle();
      if (error) throwFromPostgrest(error, "insert attendance_event");
      if (data) return rowToCamel<AttendanceEvent>(data as Record<string, unknown>);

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
      return rowToCamel<AttendanceEvent>(existing.data as Record<string, unknown>);
    },
  };
}
