import "server-only";
import type { AttendanceCorrection, AttendanceEvent, Employee, Timesheet } from "@/lib/domain/workforce";
import { dataMode } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { attendanceFromRow, correctionFromRow, rowToCamel } from "@/server/db/supabase-workforce-repo";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { serviceClient } from "@/server/supabase/clients";

/**
 * Everything needed to review and export one stretch of time, for a whole
 * organisation. Reads page through results: Supabase returns at most 1,000
 * rows per request, and a 300-person event produces far more than that.
 *
 * Callers must have checked the person's permission (timesheets:approve or
 * payroll:view) first; reads use the service role so location scoping is
 * applied by the caller.
 */
export interface TimeWindow {
  employees: Employee[];
  timesheets: Timesheet[];
  attendanceEvents: AttendanceEvent[];
  pendingCorrections: AttendanceCorrection[];
}

const PAGE = 1000;

async function pageAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  map: (row: Record<string, unknown>) => T,
  what: string,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new StorageError(`Failed to load ${what}: ${error.message}`, "unavailable", { cause: error });
    const rows = (data ?? []) as Record<string, unknown>[];
    out.push(...rows.map(map));
    if (rows.length < PAGE) return out;
  }
}

/** Timesheets starting in [fromIso, toIso), and clock punches from a day either side. */
export async function loadTimeWindow(orgId: string, fromIso: string, toIso: string): Promise<TimeWindow> {
  const padFrom = new Date(new Date(fromIso).getTime() - 86_400_000).toISOString();
  const padTo = new Date(new Date(toIso).getTime() + 86_400_000).toISOString();

  if (dataMode() === "demo") {
    const state = wf(db());
    return {
      employees: (state.employees ?? []).filter((e) => e.orgId === orgId),
      timesheets: (state.timesheets ?? []).filter((t) => t.orgId === orgId && t.startsAt >= fromIso && t.startsAt < toIso),
      attendanceEvents: (state.attendanceEvents ?? []).filter((e) => e.orgId === orgId && e.deviceAt >= padFrom && e.deviceAt < padTo),
      pendingCorrections: (state.attendanceCorrections ?? []).filter((c) => c.orgId === orgId && c.status === "pending"),
    };
  }

  const sb = serviceClient();
  const [employees, timesheets, attendanceEvents, pendingCorrections] = await Promise.all([
    pageAll(
      (a, b) => sb.from("employees").select("*").eq("org_id", orgId).order("id").range(a, b),
      (r) => rowToCamel<Employee>(r),
      "employees",
    ),
    pageAll(
      (a, b) => sb.from("timesheets").select("*").eq("org_id", orgId).gte("starts_at", fromIso).lt("starts_at", toIso).order("id").range(a, b),
      (r) => rowToCamel<Timesheet>(r),
      "timesheets",
    ),
    pageAll(
      (a, b) => sb.from("attendance_events").select("*").eq("org_id", orgId).gte("device_at", padFrom).lt("device_at", padTo).order("id").range(a, b),
      attendanceFromRow,
      "clock punches",
    ),
    pageAll(
      (a, b) => sb.from("attendance_corrections").select("*").eq("org_id", orgId).eq("status", "pending").order("id").range(a, b),
      correctionFromRow,
      "corrections",
    ),
  ]);
  return { employees, timesheets, attendanceEvents, pendingCorrections };
}
