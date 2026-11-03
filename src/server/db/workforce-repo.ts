import "server-only";
import type {
  AttendanceEvent,
  Employee,
  OffboardingCase,
  OffboardingCaseStatus,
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

  listOffboardingCases(orgId: string, opts?: ListOffboardingCasesOpts): Promise<OffboardingCase[]>;
  getOffboardingCase(orgId: string, id: string): Promise<OffboardingCase | null>;
  upsertOffboardingCase(case_: OffboardingCase, opts?: VersionedWriteOpts): Promise<OffboardingCase>;

  /**
   * Removes org membership for a user (e.g. offboarding access revocation).
   * Returns whether a membership row was removed. Does not touch employment history.
   */
  revokeOrgMembership(orgId: string, userId: string): Promise<{ revoked: boolean }>;
}
