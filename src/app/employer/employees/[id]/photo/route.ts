import { NextResponse } from "next/server";
import { findLinkedCandidate } from "@/lib/workforce/employee-photo";
import { getEmployerContext } from "@/server/auth/session";
import { dataMode, getHiringRepo, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { readDocument } from "@/server/services/storage";
import { wf } from "@/server/services/workforce";
import type { Candidate } from "@/lib/domain/types";
import type { Employee } from "@/lib/domain/workforce";

const notFound = () => new NextResponse("Not found", { status: 404 });

/**
 * Profile photo for someone employed by this organisation.
 * Served only to employers who can view People. Initials stay the fallback when there is no photo.
 */
export async function GET(_req: Request, { params }: RouteContext<"/employer/employees/[id]/photo">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("employees:view")) return notFound();

  const employee = await loadEmployee(ctx.org.id, id);
  if (!employee) return notFound();
  const candidate = await loadLinkedCandidate(employee);
  const photo = candidate?.photo;
  if (!photo || !candidate || !photo.storageKey.startsWith(`${candidate.id}/`)) return notFound();
  const bytes = readDocument(photo.storageKey);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": photo.mimeType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function loadEmployee(orgId: string, employeeId: string): Promise<Employee | null> {
  if (dataMode() === "demo") {
    return (wf(db()).employees ?? []).find((e) => e.id === employeeId && e.orgId === orgId) ?? null;
  }
  return getWorkforceRepo().getEmployee(orgId, employeeId);
}

async function loadLinkedCandidate(employee: Employee): Promise<Candidate | null> {
  if (dataMode() === "demo") {
    return findLinkedCandidate(db().candidates, employee) ?? null;
  }
  const hiring = getHiringRepo();
  if (employee.candidateId) {
    const byId = await hiring.getCandidate(employee.candidateId);
    if (byId) return byId;
  }
  if (employee.userId) {
    const byUser = await hiring.getCandidateByUserId(employee.userId);
    if (byUser) return byUser;
  }
  if (employee.email.trim()) return hiring.getCandidateByEmail(employee.email);
  return null;
}
