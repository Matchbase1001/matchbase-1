import "server-only";
import type { Notification } from "@/lib/domain/types";
import type {
  AttendanceEvent,
  Employee,
  ShiftAssignment,
  ShiftDemand,
  Timesheet,
} from "@/lib/domain/workforce";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { db } from "@/server/demo/store";
import { userClient } from "@/server/supabase/clients";
import { wf } from "@/server/services/workforce";

export type OrgWorkforceBundle = {
  employees: Employee[];
  shiftDemands: ShiftDemand[];
  shiftAssignments: ShiftAssignment[];
  timesheets: Timesheet[];
  attendanceEvents: AttendanceEvent[];
};

/**
 * Authoritative workforce reads for an organisation.
 * Demo → filtered demo store. Supabase → WorkforceRepo (RLS / service as configured).
 * Never falls back to demo when APP_DATA_MODE=supabase.
 */
export async function loadOrgWorkforce(orgId: string): Promise<OrgWorkforceBundle> {
  if (dataMode() === "demo") {
    const state = wf(db());
    return {
      employees: (state.employees ?? []).filter((e) => e.orgId === orgId),
      shiftDemands: (state.shiftDemands ?? []).filter((s) => s.orgId === orgId),
      shiftAssignments: (state.shiftAssignments ?? []).filter((a) => a.orgId === orgId),
      timesheets: (state.timesheets ?? []).filter((t) => t.orgId === orgId),
      attendanceEvents: (state.attendanceEvents ?? []).filter((e) => e.orgId === orgId),
    };
  }

  const repo = getWorkforceRepo();
  const [employees, shiftDemands, shiftAssignments, timesheets, attendanceEvents] = await Promise.all([
    repo.listEmployees(orgId),
    repo.listShiftDemands(orgId),
    repo.listShiftAssignments(orgId),
    repo.listTimesheets(orgId),
    repo.listAttendanceEvents(orgId),
  ]);
  return { employees, shiftDemands, shiftAssignments, timesheets, attendanceEvents };
}

/** Notifications for the signed-in user from the active data mode. */
export async function listNotificationsForUser(userId: string): Promise<Notification[]> {
  if (dataMode() === "demo") {
    return (db().notifications ?? []).filter((n) => n.userId === userId);
  }

  const sb = await userClient();
  const { data, error } = await sb
    .from("notifications")
    .select("id, user_id, kind, title, body, href, read_at, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    throw new StorageError(`Failed to load notifications: ${error.message}`, "unavailable");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    kind: row.kind as Notification["kind"],
    title: String(row.title),
    body: String(row.body),
    href: row.href ?? undefined,
    readAt: row.read_at ?? undefined,
    createdAt: String(row.created_at),
  }));
}

/** Employments for a user via the active workforce repository. */
export async function listEmploymentsForUser(userId: string, orgId?: string): Promise<Employee[]> {
  if (dataMode() === "demo") {
    const all = (wf(db()).employees ?? []).filter((e) => e.userId === userId);
    return orgId ? all.filter((e) => e.orgId === orgId) : all;
  }
  if (!orgId) {
    throw new StorageError(
      "listEmploymentsForUser in supabase mode requires orgId until a cross-org employment index is wired.",
      "not_configured",
    );
  }
  const employees = await getWorkforceRepo().listEmployees(orgId);
  return employees.filter((e) => e.userId === userId);
}
