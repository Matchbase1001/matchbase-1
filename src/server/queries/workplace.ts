import "server-only";
import type { Notification, Organisation, Workplace } from "@/lib/domain/types";
import { WORKPLACE_COLUMNS, workplaceFromRow } from "@/lib/domain/types";
import type { AttendanceCorrection, AttendanceEvent, Employee, ExtraHoursRequest, ShiftAssignment, ShiftDemand, ShiftSwapRequest, Timesheet } from "@/lib/domain/workforce";
import { DEFAULT_PIPELINE } from "@/lib/domain/labels";
import { employmentsMatching } from "@/server/auth/employee";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { wf } from "@/server/services/workforce";
import { requestCache } from "@/server/request-cache";

export type OrgWorkforceBundle = {
  employees: Employee[];
  shiftDemands: ShiftDemand[];
  shiftAssignments: ShiftAssignment[];
  timesheets: Timesheet[];
  attendanceEvents: AttendanceEvent[];
  attendanceCorrections: AttendanceCorrection[];
  shiftSwapRequests: ShiftSwapRequest[];
  extraHoursRequests: ExtraHoursRequest[];
};

export type OrganisationBrief = {
  id: string;
  name: string;
  settings: Organisation["settings"];
  workplaces: Workplace[];
};

const DEFAULT_ORG_SETTINGS: Organisation["settings"] = {
  defaultCurrency: "AUD",
  timezone: "Australia/Sydney",
  clarificationAutopilot: true,
  clarificationResponseDays: 5,
  clarificationMaxReminders: 2,
  pipelineStages: DEFAULT_PIPELINE,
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
      attendanceCorrections: (state.attendanceCorrections ?? []).filter((c) => c.orgId === orgId),
      shiftSwapRequests: (state.shiftSwapRequests ?? []).filter((r) => r.orgId === orgId),
      extraHoursRequests: (state.extraHoursRequests ?? []).filter((r) => r.orgId === orgId),
    };
  }

  const repo = getWorkforceRepo();
  const [employees, shiftDemands, shiftAssignments, timesheets, attendanceEvents, attendanceCorrections, shiftSwapRequests, extraHoursRequests] = await Promise.all([
    repo.listEmployees(orgId),
    repo.listShiftDemands(orgId),
    repo.listShiftAssignments(orgId),
    repo.listTimesheets(orgId),
    repo.listAttendanceEvents(orgId),
    repo.listAttendanceCorrections(orgId),
    repo.listShiftSwapRequests(orgId),
    repo.listExtraHoursRequests(orgId),
  ]);
  return {
    employees,
    shiftDemands,
    shiftAssignments,
    timesheets,
    attendanceEvents,
    attendanceCorrections,
    shiftSwapRequests,
    extraHoursRequests,
  };
}

/** Notifications for the signed-in user from the active data mode. */
const cachedNotificationsForUser = requestCache(async (userId: string): Promise<Notification[]> => {
  const { getNotificationsRepo } = await import("@/server/db");
  return getNotificationsRepo().listNotificationsForUser(userId, 100);
});

export async function listNotificationsForUser(userId: string): Promise<Notification[]> {
  return cachedNotificationsForUser(userId);
}

/**
 * Staff added by import carry claim_by_email. The first time someone signs in
 * with that (confirmed) email, those records are linked to their account so
 * they can clock in. Matching is exact on the lower-cased email.
 */
async function claimImportedEmployments(sb: Awaited<ReturnType<typeof userClient>>, userId: string): Promise<void> {
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user || user.id !== userId || !user.email || !user.email_confirmed_at) return;
  const { error } = await serviceClient()
    .from("employees")
    .update({ user_id: userId, claim_by_email: false })
    .eq("claim_by_email", true)
    .is("user_id", null)
    .eq("email", user.email.trim().toLowerCase());
  if (error) throw new StorageError(`Failed to link imported employment: ${error.message}`, "unavailable", { cause: error });
}

/**
 * Employments for a user via the active data mode.
 * Supabase: RLS self-read on employees (no demo store). Cross-org list works
 * without a prior orgId because rows are scoped by auth.uid().
 */
const cachedEmploymentsForUser = requestCache(async (userId: string, orgId: string | null, candidateId: string | null): Promise<Employee[]> => {
  if (dataMode() === "demo") {
    // Same rule as live: imported records link to the account with the same email.
    const email = db()
      .users.find((u) => u.id === userId)
      ?.email?.trim()
      .toLowerCase();
    let linked = false;
    for (const e of wf(db()).employees ?? []) {
      if (email && e.claimByEmail && !e.userId && e.email.trim().toLowerCase() === email) {
        e.userId = userId;
        e.claimByEmail = false;
        linked = true;
      }
    }
    if (linked) commit();
    const all = employmentsMatching(wf(db()).employees ?? [], userId, candidateId ?? undefined);
    return orgId ? all.filter((e) => e.orgId === orgId) : all;
  }

  const sb = await userClient();
  await claimImportedEmployments(sb, userId);
  let query = sb.from("employees").select("*");
  if (candidateId) {
    query = query.or(`user_id.eq.${userId},candidate_id.eq.${candidateId}`);
  } else {
    query = query.eq("user_id", userId);
  }
  if (orgId) query = query.eq("org_id", orgId);

  const { data, error } = await query;
  if (error) {
    throw new StorageError(`Failed to load employments: ${error.message}`, "unavailable", { cause: error });
  }
  return (data ?? []).map((row) => rowToEmployee(row as Record<string, unknown>));
});

export async function listEmploymentsForUser(userId: string, opts?: { orgId?: string; candidateId?: string }): Promise<Employee[]> {
  return cachedEmploymentsForUser(userId, opts?.orgId ?? null, opts?.candidateId ?? null);
}

/**
 * Org name / settings / workplaces for workplace labels and employee portal chrome.
 * Demo → demo store. Supabase → service role after the caller has authorised
 * employment (or membership) ownership — pure employees are not org_members,
 * so userClient RLS cannot read organisations.
 */
export async function loadOrganisationBrief(orgId: string): Promise<OrganisationBrief | null> {
  if (dataMode() === "demo") {
    const org = db().organisations.find((o) => o.id === orgId);
    if (!org) return null;
    return {
      id: org.id,
      name: org.name,
      settings: org.settings,
      workplaces: org.workplaces ?? [],
    };
  }

  const sb = serviceClient();
  const { data, error } = await sb.from("organisations").select("id, name, settings").eq("id", orgId).maybeSingle();
  if (error) {
    throw new StorageError(`Failed to load organisation: ${error.message}`, "unavailable", { cause: error });
  }
  if (!data) return null;

  const { data: workplaces, error: wpError } = await sb.from("org_workplaces").select(WORKPLACE_COLUMNS).eq("org_id", orgId);
  if (wpError) {
    throw new StorageError(`Failed to load workplaces: ${wpError.message}`, "unavailable", { cause: wpError });
  }

  const settingsRaw = data.settings;
  const settings = settingsRaw && typeof settingsRaw === "object" ? { ...DEFAULT_ORG_SETTINGS, ...(settingsRaw as object) } : DEFAULT_ORG_SETTINGS;

  return {
    id: String(data.id),
    name: String(data.name ?? "Employer"),
    settings: settings as Organisation["settings"],
    workplaces: (workplaces ?? []).map((w) => workplaceFromRow(w as Record<string, unknown>)),
  };
}

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function rowToEmployee(row: Record<string, unknown>): Employee {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  const camel = out as unknown as Employee;
  return {
    ...camel,
    id: String(camel.id),
    orgId: String(camel.orgId),
    fullName: String(camel.fullName ?? ""),
    email: String(camel.email ?? ""),
    workplaceIds: Array.isArray(camel.workplaceIds) ? camel.workplaceIds.map(String) : [],
    roleTitle: String(camel.roleTitle ?? ""),
    skills: Array.isArray(camel.skills) ? camel.skills.map(String) : [],
    qualifications: Array.isArray(camel.qualifications) ? camel.qualifications : [],
    employmentTypes: Array.isArray(camel.employmentTypes) ? camel.employmentTypes : [],
    startDate: String(camel.startDate ?? ""),
    status: camel.status,
    leave: Array.isArray(camel.leave) ? camel.leave : [],
    version: Number(camel.version ?? 1),
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
  };
}
