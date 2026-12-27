import "server-only";
import { employeePhotoSrc, employeePhotoSrcs, findLinkedCandidate, type PhotoPerson } from "@/lib/workforce/employee-photo";
import { dataMode } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { db } from "@/server/demo/store";
import { loadCandidatePhoto } from "@/server/queries/candidate-photo";
import { serviceClient } from "@/server/supabase/clients";

type EmploymentIdentity = { id: string; candidateId?: string; userId?: string; email?: string };

type LinkedCandidate = PhotoPerson & { photo?: { storageKey: string; mimeType: "image/jpeg" | "image/png" | "image/webp"; sizeBytes: number; uploadedAt: string } };

async function loadLinkedPeople(employees: readonly EmploymentIdentity[]): Promise<LinkedCandidate[]> {
  const sb = serviceClient();
  const candidateIds = [...new Set(employees.map((employee) => employee.candidateId).filter((id): id is string => !!id))];
  const userIds = [...new Set(employees.map((employee) => employee.userId).filter((id): id is string => !!id))];
  const emails = [...new Set(employees.flatMap((employee) => {
    const email = employee.email?.trim();
    return email ? [email, email.toLowerCase()] : [];
  }))];
  const rows = new Map<string, { id: string; userId?: string; email: string }>();

  const take = (data: { id?: unknown; user_id?: unknown; email?: unknown }[] | null) => {
    for (const row of data ?? []) {
      const id = String(row.id ?? "");
      if (!id) continue;
      rows.set(id, {
        id,
        userId: row.user_id ? String(row.user_id) : undefined,
        email: String(row.email ?? ""),
      });
    }
  };

  if (candidateIds.length) {
    const { data, error } = await sb.from("candidates").select("id, user_id, email").in("id", candidateIds);
    if (error) throw new StorageError(`Could not load employee profiles: ${error.message}`, "unavailable", { cause: error });
    take(data);
  }
  if (userIds.length) {
    const { data, error } = await sb.from("candidates").select("id, user_id, email").in("user_id", userIds);
    if (error) throw new StorageError(`Could not load employee profiles: ${error.message}`, "unavailable", { cause: error });
    take(data);
  }
  if (emails.length) {
    const { data, error } = await sb.from("candidates").select("id, user_id, email").in("email", emails);
    if (error) throw new StorageError(`Could not load employee profiles: ${error.message}`, "unavailable", { cause: error });
    take(data);
  }

  const people = [...rows.values()];
  if (!people.length) return [];
  const photos = new Map<string, LinkedCandidate["photo"]>();
  const ids = people.map((person) => person.id);
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const { data, error } = await sb.from("candidate_photos").select("candidate_id, storage_key, mime_type, size_bytes, uploaded_at").in("candidate_id", chunk);
    if (error) throw new StorageError(`Could not load employee photos: ${error.message}`, "unavailable", { cause: error });
    for (const row of data ?? []) {
      const record = row as Record<string, unknown>;
      const mime = record.mime_type === "image/png" || record.mime_type === "image/webp" ? record.mime_type : "image/jpeg";
      photos.set(String(record.candidate_id), {
        storageKey: String(record.storage_key),
        mimeType: mime,
        sizeBytes: Number(record.size_bytes),
        uploadedAt: String(record.uploaded_at),
      });
    }
  }
  return people.map((person) => ({ ...person, photo: photos.get(person.id) }));
}

/** Photo URLs for People, keyed by employee id. People without a profile photo are omitted. */
export async function photoSrcByEmployee(employees: readonly EmploymentIdentity[]): Promise<Record<string, string>> {
  if (!employees.length) return {};
  if (dataMode() === "demo") return employeePhotoSrcs(employees, db().candidates);
  return employeePhotoSrcs(employees, await loadLinkedPeople(employees));
}

/** Photo URL for one employment record, when that person has uploaded a profile picture. */
export async function photoSrcForEmployee(employee: EmploymentIdentity): Promise<string | undefined> {
  return (await photoSrcByEmployee([employee]))[employee.id];
}

/** Linked profile photo for an employment record, including the private storage key. */
export async function loadEmployeeProfilePhoto(
  employee: EmploymentIdentity,
): Promise<{ candidateId: string; photo: NonNullable<LinkedCandidate["photo"]> } | undefined> {
  if (dataMode() === "demo") {
    const person = findLinkedCandidate(db().candidates, employee);
    return person?.photo ? { candidateId: person.id, photo: person.photo } : undefined;
  }
  const person = findLinkedCandidate(await loadLinkedPeople([employee]), employee);
  if (!person) return undefined;
  const photo = person.photo ?? (await loadCandidatePhoto(person.id));
  return photo ? { candidateId: person.id, photo } : undefined;
}

export { employeePhotoSrc };
