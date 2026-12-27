import { canPublishPublicly, verificationStatus } from "@/lib/abn/legitimacy";
import type { Candidate, Job, Organisation, User } from "@/lib/domain/types";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { VERIFICATION_LABEL, verificationStatus as employmentStatus } from "@/lib/profile/passport";

export const PAGE_SIZE = 20;

export type AccountKind = "admin" | "candidate" | "employer";
export type AccountStatus = "active" | "suspended";

/** The only account that can have the Admin account type. */
export const ADMIN_ACCOUNT_EMAIL = "admin@matchbase.com.au";

/** The only Admin account type: the portal admin on the reserved address. */
export function isAdminAccount(user: Pick<User, "email" | "platformRole">): boolean {
  return user.platformRole === "portal_admin" && user.email.trim().toLowerCase() === ADMIN_ACCOUNT_EMAIL;
}

const BUSINESS_STATUS: Record<ReturnType<typeof verificationStatus>, string> = {
  unverified: "Unverified",
  pending_review: "Pending review",
  abn_validated: "ABN checked",
  business_verified: "Business verified",
  restricted: "Restricted",
};

export function pageOf<T>(items: T[], page: number) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page || 1), pages);
  const start = (current - 1) * PAGE_SIZE;
  return { rows: items.slice(start, start + PAGE_SIZE), total: items.length, pages, page: current };
}

export function employerOrgs(userId: string, orgs: Organisation[], members: { userId: string; orgId: string }[]): Organisation[] {
  const ids = new Set(members.filter((member) => member.userId === userId).map((member) => member.orgId));
  return orgs.filter((org) => ids.has(org.id));
}

export function userKinds(user: User, candidates: { userId?: string }[], members: { userId: string }[]): AccountKind[] {
  const kinds: AccountKind[] = [];
  if (isAdminAccount(user)) kinds.push("admin");
  if (user.candidateId || candidates.some((candidate) => candidate.userId === user.id)) kinds.push("candidate");
  if (members.some((member) => member.userId === user.id)) kinds.push("employer");
  return kinds;
}

export function accountStatus(orgs: Pick<Organisation, "suspendedAt">[]): AccountStatus {
  return orgs.some((org) => org.suspendedAt) ? "suspended" : "active";
}

export function businessStatusLabel(org: Pick<Organisation, "verification">): string {
  return BUSINESS_STATUS[verificationStatus(org)];
}

export function identityLabel(candidate: Pick<Candidate, "identityVerification">): string {
  if (identityIsVerified(candidate.identityVerification)) return "Identity verified";
  const status = candidate.identityVerification?.status;
  if (status === "processing") return "Identity check in progress";
  if (status === "unsuccessful") return "Identity check unsuccessful";
  if (status === "unavailable") return "Identity check unavailable";
  return "Not verified";
}

export function userVerificationLabel(user: User, candidates: Candidate[], orgs: Organisation[]): string {
  const profile = candidates.find((candidate) => candidate.id === user.candidateId || candidate.userId === user.id);
  const parts: string[] = [];
  if (profile) parts.push(identityLabel(profile));
  if (orgs.length) parts.push(orgs.map(businessStatusLabel).join(", "));
  return parts.join(" · ") || "No verification record";
}

export function matchesQuery(haystack: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return haystack.toLowerCase().includes(needle);
}

export function canRestoreListing(
  org: Pick<Organisation, "verification" | "suspendedAt">,
  job: Pick<Job, "status">,
): { ok: true } | { ok: false; reason: string } {
  if (job.status === "open") return { ok: false, reason: "This listing is already open." };
  if (job.status === "draft") return { ok: false, reason: "Drafts are not public listings." };
  if (org.suspendedAt) return { ok: false, reason: "The employer organisation is suspended." };
  if (!canPublishPublicly(org)) return { ok: false, reason: "The business is not verified, so the listing cannot be made public." };
  return { ok: true };
}

export function pendingEmploymentEvidence(candidates: Candidate[]) {
  return candidates.flatMap((candidate) =>
    candidate.experience
      .filter((entry) => entry.verification?.method === "evidence" && employmentStatus(entry) === "pending" && entry.verification.evidence)
      .map((entry) => ({ candidate, entry, label: VERIFICATION_LABEL[employmentStatus(entry)] })),
  );
}

export function kindLabel(kind: AccountKind): string {
  if (kind === "admin") return "Admin";
  if (kind === "candidate") return "Candidate";
  return "Employer";
}
