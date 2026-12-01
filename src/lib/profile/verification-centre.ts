import type { Candidate, EducationEntry, ExperienceEntry, QualificationFact, SkillOffer } from "@/lib/domain/types";
import { uniqueSkills } from "@/lib/profile/experience";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { credentialTiming, shareableVerification, verificationSummary } from "@/lib/profile/passport";

/**
 * Identity is a separate category from email confirmation.
 * No provider is connected, so this never reports a pass.
 */
export const IDENTITY_VERIFICATION = {
  status: "not_available" as const,
  label: "Not available",
  summary: "Confirm that you are the person represented by your Matchbase profile.",
  reason: "No identity provider is connected. Confirming your email, or uploading a photo, does not verify your identity.",
  setup: [
    "Contract a provider that checks a government photo ID.",
    "Add that provider in src/server/verification/providers.ts. The file there only returns pending and must not be treated as a pass.",
    "Store the provider secret on the server. A key in the browser cannot start a check.",
  ],
};

export type QualificationCentreStatus = "candidate_provided" | "evidence_uploaded" | "expired";

export function qualificationCentreStatus(item: Pick<QualificationFact, "source" | "expiresAt" | "document">): QualificationCentreStatus {
  if (credentialTiming(item.expiresAt) === "expired") return "expired";
  if (item.source === "evidence_uploaded" || item.document) return "evidence_uploaded";
  return "candidate_provided";
}

export const QUALIFICATION_STATUS_LABEL: Record<QualificationCentreStatus, string> = {
  candidate_provided: "Candidate provided",
  evidence_uploaded: "Evidence uploaded",
  expired: "Expired",
};

export type SkillCentreLevel = "employer_confirmed" | "supported_by_employment" | "supported_by_qualification" | "declared";

export function skillCentreLevels(input: {
  skills: readonly string[];
  experience: readonly ExperienceEntry[];
  qualifications?: readonly QualificationFact[];
  skillOffers?: readonly SkillOffer[];
}): { name: string; level: SkillCentreLevel; detail?: string }[] {
  const confirmed = new Map<string, string>();
  for (const offer of input.skillOffers ?? []) {
    if (!offer.acceptedAt || offer.declinedAt) continue;
    confirmed.set(offer.name.toLowerCase(), offer.confirmedByName);
  }
  const supported = new Map<string, string>();
  for (const entry of input.experience) {
    if (shareableVerification(entry.verification)?.status !== "verified") continue;
    for (const skill of entry.skills ?? []) {
      const key = skill.toLowerCase();
      if (!confirmed.has(key) && !supported.has(key)) supported.set(key, entry.title);
    }
  }
  const qualified = new Map<string, string>();
  for (const item of input.qualifications ?? []) {
    if (item.source !== "verified" || credentialTiming(item.expiresAt) === "expired") continue;
    for (const skill of input.skills) {
      const key = skill.toLowerCase();
      if (confirmed.has(key) || supported.has(key) || qualified.has(key)) continue;
      if (item.name.toLowerCase() === key) qualified.set(key, item.name);
    }
  }
  const names = uniqueSkills([...input.skills, ...confirmed.keys(), ...[...supported.keys()]]);
  return names.map((name) => {
    const key = name.toLowerCase();
    if (confirmed.has(key)) return { name, level: "employer_confirmed" as const, detail: confirmed.get(key) };
    if (supported.has(key)) return { name, level: "supported_by_employment" as const, detail: supported.get(key) };
    if (qualified.has(key)) return { name, level: "supported_by_qualification" as const, detail: qualified.get(key) };
    return { name, level: "declared" as const };
  });
}

export const SKILL_LEVEL_LABEL: Record<SkillCentreLevel, string> = {
  employer_confirmed: "Employer confirmed",
  supported_by_employment: "Supported by verified employment",
  supported_by_qualification: "Supported by verified qualification",
  declared: "Candidate declared",
};

export function identityCentreLabel(record: Candidate["identityVerification"], providerConfigured: boolean) {
  if (identityIsVerified(record)) return { label: "Identity verified", tone: "intelligence" as const };
  if (record?.status === "processing") return { label: "Processing", tone: "neutral" as const };
  if (record?.status === "unsuccessful") return { label: "Unsuccessful", tone: "warning" as const };
  if (record?.status === "draft") return { label: "In progress", tone: "outline" as const };
  if (!providerConfigured) return { label: "Not available", tone: "outline" as const };
  return { label: "Not started", tone: "outline" as const };
}

/** Colour of the candidate Verify navigation item. */
export type AccountVerificationTone = "incomplete" | "partial" | "complete";

/**
 * Incomplete until a verification step is finished.
 * Partial once identity, an employer-confirmed role, or an issuer-verified qualification is done, but not all three.
 * Complete matches Fully verified: identity, one employer-confirmed role, and one issuer-verified qualification.
 */
export function accountVerificationTone(input: Parameters<typeof passportCounts>[0]): AccountVerificationTone {
  const counts = passportCounts(input);
  const identityDone = counts.identity === "verified";
  const employmentDone = counts.employment.employerVerified > 0;
  const qualificationsDone = counts.qualificationsVerified > 0;
  const done = [identityDone, employmentDone, qualificationsDone].filter(Boolean).length;
  if (done === 3) return "complete";
  if (done > 0 || counts.skillsConfirmed > 0) return "partial";
  return "incomplete";
}

export function passportCounts(input: {
  experience: readonly ExperienceEntry[];
  qualifications: readonly QualificationFact[];
  education?: readonly EducationEntry[];
  skills: readonly string[];
  skillOffers?: readonly SkillOffer[];
  identity?: Candidate["identityVerification"];
}) {
  const employment = verificationSummary(input.experience);
  const qualifications = input.qualifications.map(qualificationCentreStatus);
  const skills = skillCentreLevels(input);
  return {
    identity: identityIsVerified(input.identity) ? ("verified" as const) : IDENTITY_VERIFICATION.status,
    employment,
    qualificationRecords: input.qualifications.length + (input.education?.length ?? 0),
    qualificationsUploaded: qualifications.filter((status) => status === "evidence_uploaded").length,
    qualificationsExpired: qualifications.filter((status) => status === "expired").length,
    qualificationsVerified: input.qualifications.filter((item) => item.source === "verified" && credentialTiming(item.expiresAt) !== "expired").length,
    skillsConfirmed: skills.filter((skill) => skill.level === "employer_confirmed").length,
    skillsSupported: skills.filter((skill) => skill.level === "supported_by_employment").length,
    skillsDeclared: skills.filter((skill) => skill.level === "declared").length,
  };
}
