/** A person record that may own a profile photo. */
export type PhotoPerson = {
  id: string;
  userId?: string;
  email: string;
  photo?: { uploadedAt: string };
};

/** Employment identity used to find that person's profile. */
export type PhotoIdentity = {
  candidateId?: string;
  userId?: string;
  email?: string;
};

/**
 * Match the profile behind an employment record.
 * Candidate id, then login user, then email. Empty email never matches.
 */
export function findLinkedCandidate<T extends PhotoPerson>(candidates: readonly T[], identity: PhotoIdentity): T | undefined {
  if (identity.candidateId) {
    const byId = candidates.find((c) => c.id === identity.candidateId);
    if (byId) return byId;
  }
  if (identity.userId) {
    const byUser = candidates.find((c) => c.userId === identity.userId);
    if (byUser) return byUser;
  }
  const email = identity.email?.trim().toLowerCase();
  if (!email) return undefined;
  return candidates.find((c) => c.email.trim().toLowerCase() === email);
}

/** Private photo URL for an employer who can view this employment. Cache-busts on upload time. */
export function employeePhotoSrc(employeeId: string, uploadedAt: string): string {
  return `/employer/employees/${employeeId}/photo?v=${encodeURIComponent(uploadedAt)}`;
}

/** employeeId → photo URL, only for people who actually have a profile photo. */
export function employeePhotoSrcs<T extends PhotoPerson>(
  employees: readonly { id: string; candidateId?: string; userId?: string; email?: string }[],
  candidates: readonly T[],
): Record<string, string> {
  const srcs: Record<string, string> = {};
  for (const employee of employees) {
    const person = findLinkedCandidate(candidates, employee);
    if (!person?.photo?.uploadedAt) continue;
    srcs[employee.id] = employeePhotoSrc(employee.id, person.photo.uploadedAt);
  }
  return srcs;
}

/** Photo URL keyed by employee id and login user id, for chat and directory rows. */
export function photoSrcByPersonId(
  employees: readonly { id: string; userId?: string }[],
  photoByEmployeeId: Record<string, string>,
): Record<string, string> {
  const srcs: Record<string, string> = {};
  for (const employee of employees) {
    const src = photoByEmployeeId[employee.id];
    if (!src) continue;
    srcs[employee.id] = src;
    if (employee.userId) srcs[employee.userId] = src;
  }
  return srcs;
}
