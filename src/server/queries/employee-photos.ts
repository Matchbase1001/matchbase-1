import "server-only";
import { employeePhotoSrc, employeePhotoSrcs } from "@/lib/workforce/employee-photo";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";

type EmploymentIdentity = { id: string; candidateId?: string; userId?: string; email?: string };

/** Photo URLs for People, keyed by employee id. People without a profile photo are omitted. */
export async function photoSrcByEmployee(employees: readonly EmploymentIdentity[]): Promise<Record<string, string>> {
  if (dataMode() === "demo") return employeePhotoSrcs(employees, db().candidates);
  const hiring = getHiringRepo();
  const srcs: Record<string, string> = {};
  await Promise.all(
    employees.map(async (employee) => {
      let person = employee.candidateId ? await hiring.getCandidate(employee.candidateId) : null;
      if (!person && employee.userId) person = await hiring.getCandidateByUserId(employee.userId);
      if (!person && employee.email?.trim()) person = await hiring.getCandidateByEmail(employee.email);
      if (!person?.photo?.uploadedAt) return;
      srcs[employee.id] = employeePhotoSrc(employee.id, person.photo.uploadedAt);
    }),
  );
  return srcs;
}
