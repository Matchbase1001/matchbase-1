import { SKILL_CATALOG } from "@/lib/domain/skills";
import type { EmploymentVerification, EmploymentVerificationStatus, ExperienceEntry, QualificationFact, WeeklyAvailability } from "@/lib/domain/types";

export const VERIFICATION_LABEL: Record<EmploymentVerificationStatus, string> = {
  self_reported: "Self-reported",
  requested: "Verification requested",
  pending: "Pending",
  verified: "Verified",
  unable_to_verify: "Unable to verify",
};

export function verificationStatus(entry: ExperienceEntry): EmploymentVerificationStatus {
  return entry.verification?.status ?? "self_reported";
}

/** What an employer is allowed to see. Hidden confirmations stay self-reported. Evidence files are omitted. */
export function shareableVerification(verification: EmploymentVerification | undefined): EmploymentVerification | undefined {
  if (!verification || verification.hiddenFromShare) return undefined;
  if (verification.method === "evidence") {
    return { status: verification.status === "verified" ? "pending" : verification.status, method: "evidence" };
  }
  return {
    status: verification.status,
    method: verification.method,
    verifiedAt: verification.verifiedAt,
    verifiedByName: verification.verifiedByName,
    confirmerRole: verification.confirmerRole,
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
