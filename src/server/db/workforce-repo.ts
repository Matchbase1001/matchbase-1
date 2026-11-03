import "server-only";
import type {
  AttendanceCorrection,
  AttendanceCorrectionStatus,
  AttendanceEvent,
  Employee,
  OffboardingCase,
  OffboardingCaseStatus,
  ScheduledWorkforceJob,
  ShiftAssignment,
  ShiftDemand,
  Timesheet,
} from "@/lib/domain/workforce";

export interface ListShiftDemandsOpts {
  from?: string;
  to?: string;
  workplaceId?: string;
}

export interface ListShiftAssignmentsOpts {
  shiftId?: string;
  employeeId?: string;
}

export interface ListTimesheetsOpts {
  employeeId?: string;
}

export interface ListAttendanceEventsOpts {
  employeeId?: string;
}

export interface ListAttendanceCorrectionsOpts {
  employeeId?: string;
  status?: AttendanceCorrectionStatus | AttendanceCorrectionStatus[];
}

export interface ListOffboardingCasesOpts {
  employeeId?: string;
  status?: OffboardingCaseStatus | OffboardingCaseStatus[];
}

export interface VersionedWriteOpts {
  /** When set, update fails with StorageError(conflict) if the stored version/revision differs. */
  expectedVersion?: number;
}

/**
 * Core workforce reads/writes used by schedule, employees, timesheets,
 * attendance and offboarding. Actions should migrate onto this interface
 * incrementally; demo mode remains fully functional via the demo implementation.
 */
export interface WorkforceRepo {
  listEmployees(orgId: string): Promise<Employee[]>;
  getEmployee(orgId: string, employeeId: string): Promise<Employee | null>;
  upsertEmployee(employee: Employee, opts?: VersionedWriteOpts): Promise<Employee>;
  /**
   * Active employees considered for payroll inclusion.
   * Does not assert readiness (profiles, rates, etc.) — callers apply that separately.
   */
  listActiveEmployeesForPayroll(orgId: string): Promise<Employee[]>;

  listShiftDemands(orgId: string, opts?: ListShiftDemandsOpts): Promise<ShiftDemand[]>;
  getShiftDemand(orgId: string, id: string): Promise<ShiftDemand | null>;
  /** Optimistic check uses `revision` (shift demands do not have `version`). */
  upsertShiftDemand(demand: ShiftDemand, opts?: VersionedWriteOpts): Promise<ShiftDemand>;

  listShiftAssignments(orgId: string, opts?: ListShiftAssignmentsOpts): Promise<ShiftAssignment[]>;
  getShiftAssignment(orgId: string, id: string): Promise<ShiftAssignment | null>;
  upsertShiftAssignment(assignment: ShiftAssignment, opts?: VersionedWriteOpts): Promise<ShiftAssignment>;

  listTimesheets(orgId: string, opts?: ListTimesheetsOpts): Promise<Timesheet[]>;
  getTimesheet(orgId: string, id: string): Promise<Timesheet | null>;
  upsertTimesheet(timesheet: Timesheet, opts?: VersionedWriteOpts): Promise<Timesheet>;

  listAttendanceEvents(orgId: string, opts?: ListAttendanceEventsOpts): Promise<AttendanceEvent[]>;
  /** Inserts or returns the existing row when (orgId, clientOpId) already exists. */
  insertAttendanceEvent(event: AttendanceEvent): Promise<AttendanceEvent>;

  listAttendanceCorrections(orgId: string, opts?: ListAttendanceCorrectionsOpts): Promise<AttendanceCorrection[]>;
  getAttendanceCorrection(orgId: string, id: string): Promise<AttendanceCorrection | null>;
  /**
   * Exactly-once create: inserts or returns the existing row when `correction.id` already exists.
   * Callers should pass a stable client id on retries; otherwise generate a new id.
   */
  insertAttendanceCorrection(correction: AttendanceCorrection): Promise<AttendanceCorrection>;
  /** Full replace/update by id (review decisions, relatedTimesheetId after approve). */
  upsertAttendanceCorrection(correction: AttendanceCorrection): Promise<AttendanceCorrection>;

  /**
   * Marks a draft/calculated/approved pay run as needs_recalculation when attendance
   * mutates a reserved timesheet. Idempotent when already needs_recalculation.
   * Returns true when the run was updated or already invalidated.
   */
  markPayRunNeedsRecalculation(orgId: string, payRunId: string, at: string): Promise<boolean>;

  listOffboardingCases(orgId: string, opts?: ListOffboardingCasesOpts): Promise<OffboardingCase[]>;
  getOffboardingCase(orgId: string, id: string): Promise<OffboardingCase | null>;
  upsertOffboardingCase(case_: OffboardingCase, opts?: VersionedWriteOpts): Promise<OffboardingCase>;

  /**
   * Removes org membership for a user (e.g. offboarding access revocation).
   * Returns whether a membership row was removed. Does not touch employment history.
   */
  revokeOrgMembership(orgId: string, userId: string): Promise<{ revoked: boolean }>;

  /** Membership row used for sole-owner / retain checks during offboarding. */
  findOrgMembership(
    orgId: string,
    userId: string,
  ): Promise<{ id: string; role: string } | null>;

  /** Count of owner-role members in the org (sole-owner guard). */
  countOrgOwners(orgId: string): Promise<number>;

  /** Insert or update a durable scheduled workforce job (unique on idempotencyKey). */
  upsertScheduledJob(job: ScheduledWorkforceJob): Promise<ScheduledWorkforceJob>;
  getScheduledJob(orgId: string, id: string): Promise<ScheduledWorkforceJob | null>;
  getScheduledJobByIdempotencyKey(idempotencyKey: string): Promise<ScheduledWorkforceJob | null>;
  /**
   * Pending jobs of `kind` whose effective due time (nextAttemptAt ?? runAfter) is <= asOf.
   * Does not claim them.
   */
  listDueScheduledJobs(kind: ScheduledWorkforceJob["kind"], asOf: Date): Promise<ScheduledWorkforceJob[]>;
  /**
   * Atomic claim: pending → running where status is still pending and due.
   * Sets a lease so hung workers can be recovered. Returns null if race lost / not due.
   */
  claimScheduledJob(id: string, asOf: Date, leaseMs?: number): Promise<ScheduledWorkforceJob | null>;
  /**
   * Requeue `running` jobs whose lease expired back to `pending` with backoff.
   * Returns how many rows were recovered.
   */
  recoverExpiredScheduledJobLeases(
    kind: ScheduledWorkforceJob["kind"],
    asOf: Date,
    backoffMs?: number,
  ): Promise<number>;
  /** Extend the lease on a claimed running job (heartbeat). */
  heartbeatScheduledJob(id: string, leaseExpiresAt: Date): Promise<void>;
  updateScheduledJob(job: ScheduledWorkforceJob): Promise<ScheduledWorkforceJob>;
}
