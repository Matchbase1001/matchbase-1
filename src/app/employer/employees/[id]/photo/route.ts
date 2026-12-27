import { NextResponse } from "next/server";
import { canUseTeamChat } from "@/lib/chat/team-auth";
import type { Employee } from "@/lib/domain/workforce";
import { getEmployerContext, getSessionUser } from "@/server/auth/session";
import { createSupabaseWorkforceRepo, dataMode, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadEmployeeProfilePhoto } from "@/server/queries/employee-photos";
import { loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { readStoredFile } from "@/server/services/storage";
import { wf } from "@/server/services/workforce";
import { serviceClient } from "@/server/supabase/clients";

const notFound = () => new NextResponse("Not found", { status: 404 });

/**
 * Profile photo for someone employed by this organisation.
 * Employers who can view People, and teammates who share the team, can load it.
 * Initials stay the fallback when there is no photo.
 */
export async function GET(_req: Request, { params }: RouteContext<"/employer/employees/[id]/photo">) {
  const { id } = await params;
  const session = await getSessionUser();
  if (!session) return notFound();

  const employee = await loadEmployeeById(id);
  if (!employee) return notFound();
  if (!(await canViewEmployeePhoto(employee, session.user.id))) return notFound();

  const linked = await loadEmployeeProfilePhoto(employee);
  if (!linked?.photo || !linked.photo.storageKey.startsWith(`${linked.candidateId}/`)) return notFound();
  const bytes = await readStoredFile(linked.photo.storageKey);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": linked.photo.mimeType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function canViewEmployeePhoto(employee: Employee, userId: string): Promise<boolean> {
  const employer = await getEmployerContext();
  if (employer && employer.org.id === employee.orgId && employer.can("employees:view")) return true;
  const snap = await loadTeamAuthSnapshot(employee.orgId);
  return canUseTeamChat(snap, employee.orgId, userId);
}

async function loadEmployeeById(employeeId: string): Promise<Employee | null> {
  if (dataMode() === "demo") {
    return (wf(db()).employees ?? []).find((employee) => employee.id === employeeId) ?? null;
  }
  const employer = await getEmployerContext();
  if (employer) {
    const owned = await getWorkforceRepo().getEmployee(employer.org.id, employeeId);
    if (owned) return owned;
  }
  const { data, error } = await serviceClient().from("employees").select("id, org_id").eq("id", employeeId).maybeSingle();
  if (error || !data) return null;
  return createSupabaseWorkforceRepo({ useServiceRole: true }).getEmployee(String(data.org_id), employeeId);
}
