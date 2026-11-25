import { SKILL_CATALOG } from "@/lib/domain/skills";
import type { EmploymentVerification, EmploymentVerificationStatus, ExperienceEntry, QualificationFact, WeeklyAvailability } from "@/lib/domain/types";

export const VERIFICATION_LABEL: Record<EmploymentVerificationStatus, string> = {
  self_reported: "Candidate provided",
  requested: "Awaiting employer confirmation",
  pending: "Evidence awaiting review",
  documents_reviewed: "Documents reviewed",
  verified: "Employer verified",
  partial: "Partly confirmed",
  disputed: "Disputed",
  unable_to_verify: "Verification could not be completed",
  expired: "Request expired",
  revoked: "Request cancelled",
};

export const VERIFICATION_TONE: Record<EmploymentVerificationStatus, "positive" | "warning" | "outline" | "intelligence" | "neutral"> = {
  self_reported: "outline",
  requested: "neutral",
  pending: "warning",
  documents_reviewed: "intelligence",
  verified: "positive",
  partial: "intelligence",
  disputed: "warning",
  unable_to_verify: "warning",
  expired: "outline",
  revoked: "outline",
};

export function verificationStatus(entry: ExperienceEntry): EmploymentVerificationStatus {
  return entry.verification?.status ?? "self_reported";
}

/** What an employer is allowed to see. Hidden confirmations, files, contact details and link secrets stay private. */
export function shareableVerification(verification: EmploymentVerification | undefined): EmploymentVerification | undefined {
  if (!verification || verification.hiddenFromShare) return undefined;
  const status = verification.method === "evidence" && (verification.status === "verified" || verification.status === "partial") ? "documents_reviewed" : verification.status;
  return {
    status,
    method: verification.method,
    verifiedAt: verification.verifiedAt,
    verifiedByName: verification.method === "evidence" ? undefined : verification.verifiedByName,
    confirmerRole: verification.method === "evidence" ? undefined : verification.confirmerRole,
    authority: verification.method === "evidence" ? undefined : verification.authority,
    confirmed: verification.method === "evidence" ? undefined : verification.confirmed,
  };
}

export function verificationSummary(entries: readonly ExperienceEntry[]) {
  const statuses = entries.map((entry) => shareableVerification(entry.verification)?.status ?? "self_reported");
  return {
    employerVerified: statuses.filter((status) => status === "verified").length,
    partial: statuses.filter((status) => status === "partial").length,
    documentsReviewed: statuses.filter((status) => status === "documents_reviewed").length,
    awaiting: statuses.filter((status) => status === "requested" || status === "pending").length,
    candidateProvided: statuses.filter((status) => status === "self_reported" || status === "unable_to_verify" || status === "disputed" || status === "expired" || status === "revoked").length,
  };
}

export function shareableExperience(entry: ExperienceEntry, maskCurrentEmployer: boolean): ExperienceEntry {
  const current = !entry.endDate;
  const verification = shareableVerification(entry.verification);
  return {
    ...entry,
    employer: maskCurrentEmployer && current ? entry.industry || "Current employer" : entry.employer,
    verification: verification ? { ...verification, status: verification.status } : undefined,
    source: verification?.status === "verified" ? "employer_confirmed" : entry.source,
  };
}

export function employerNameMatches(orgName: string, employer: string): boolean {
  const norm = (value: string) =>
    value
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/\b(pty|ltd|limited|collective|group|inc|co)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const left = norm(orgName);
  const right = norm(employer);
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

export function skillCategory(name: string): string {
  const key = name.toLowerCase();
  for (const group of SKILL_CATALOG) {
    if (group.skills.some((skill) => skill.toLowerCase() === key)) return group.category;
  }
  return "Other";
}

export function groupSkills(skills: readonly string[]): { category: string; skills: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const skill of skills) {
    const category = skillCategory(skill);
    const list = groups.get(category) ?? [];
    list.push(skill);
    groups.set(category, list);
  }
  return [...groups.entries()].map(([category, names]) => ({ category, skills: names }));
}

export function skillOrigins(skills: readonly string[], experience: readonly ExperienceEntry[]): Record<string, string[]> {
  const origins: Record<string, string[]> = {};
  for (const skill of skills) {
    const roles = experience.filter((entry) => entry.skills?.some((item) => item.toLowerCase() === skill.toLowerCase())).map((entry) => entry.title);
    if (roles.length) origins[skill.toLowerCase()] = roles;
  }
  return origins;
}

export function credentialTiming(expiresAt: string | undefined, now = new Date()): "none" | "current" | "soon" | "expired" {
  if (!expiresAt) return "none";
  const end = new Date(`${expiresAt.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(end.getTime())) return "none";
  const today = new Date(now.toISOString().slice(0, 10) + "T00:00:00");
  const days = (end.getTime() - today.getTime()) / 86_400_000;
  if (days < 0) return "expired";
  if (days <= 60) return "soon";
  return "current";
}

export function profileCompletion(input: {
  headline: string;
  summary: string;
  experience: readonly unknown[];
  skills: readonly unknown[];
  availability?: WeeklyAvailability;
}): { label: string; done: boolean }[] {
  const days = input.availability ? Object.values(input.availability.days) : [];
  return [
    { label: "Headline", done: input.headline.trim().length > 0 },
    { label: "Summary", done: input.summary.trim().length > 0 },
    { label: "A role", done: input.experience.length > 0 },
    { label: "A skill", done: input.skills.length > 0 },
    { label: "Availability", done: days.some((day) => day.status === "available" || day.status === "unavailable") },
  ];
}

/** Qualifications shown to someone else: no files, and an upload is not called verified. */
export function shareableQualification(item: QualificationFact): QualificationFact {
  return {
    name: item.name,
    issuer: item.issuer,
    number: item.number,
    expiresAt: item.expiresAt,
    achievedAt: item.achievedAt,
    source: item.source === "verified" ? "evidence_uploaded" : item.source,
  };
}
