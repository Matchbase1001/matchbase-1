"use server";

import { revalidatePath } from "next/cache";
import { decideExternalVerification, employerContactError, isSelfVerification } from "@/lib/profile/employment-decision";
import { employerNameMatches } from "@/lib/profile/passport";
import { suggestSkillsFromText } from "@/lib/profile/skill-suggestions";
import { createVerificationSecret, verificationSecretsMatch } from "@/lib/profile/verification-token";
import type { Candidate, ExperienceEntry, VerifierAuthority } from "@/lib/domain/types";
import { EMPLOYMENT_VERIFY_PURPOSE, verifyToken } from "@/server/auth/tokens";
import { getSessionUser, requireCandidate, requireEmployer } from "@/server/auth/session";
import { externalEmailAvailability } from "@/server/services/external-email";
import { audit, notify } from "@/server/services/audit";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { persistCandidate as persistOwnCandidate } from "@/server/profile/save-candidate";
import { listLiveCandidates, loadLiveCandidate, saveLiveCandidate } from "@/server/queries/live-admin";
import { deleteStoredDocument, storeQualificationEvidence, UploadError } from "@/server/services/storage";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

async function loadCandidateRecord(candidateId: string) {
  return dataMode() === "supabase" ? loadLiveCandidate(candidateId) : db().candidates.find((item) => item.id === candidateId);
}

async function employedHere(orgId: string, candidateId: string) {
  if (dataMode() === "supabase") {
    const employees = await getWorkforceRepo().listEmployees(orgId);
    return employees.find((item) => item.candidateId === candidateId && item.status === "active");
  }
  return (db().employees ?? []).find((item) => item.orgId === orgId && item.candidateId === candidateId && item.status === "active");
}

function refreshCandidate(candidateId: string) {
  revalidatePath("/candidate", "layout");
  revalidatePath("/employer/candidates", "layout");
  revalidatePath(`/employer/candidates/${candidateId}`, "layout");
}

async function persistOwn(candidate: Candidate) {
  if (dataMode() === "supabase") await persistOwnCandidate(candidate);
  else commit();
  refreshCandidate(candidate.id);
}

async function persistManaged(candidate: Candidate) {
  if (dataMode() === "supabase") await saveLiveCandidate(candidate);
  else commit();
  refreshCandidate(candidate.id);
}

function entryOrThrow(entries: ExperienceEntry[], experienceId: string) {
  const entry = entries.find((item) => item.id === experienceId);
  if (!entry) throw new UserFacingError("That role is no longer on the profile.");
  return entry;
}

const REQUEST_TTL_DAYS = 21;
const MAX_REMINDERS = 2;

/** Asks a named employer to confirm one role. Email is only reported sent when a provider accepts it. */
export async function requestEmploymentVerification(
  experienceId: string,
  input: { email: string; contactName: string; consent: boolean; authority?: VerifierAuthority; contactRole?: string },
): Promise<ActionResult<{ link: string; emailed: false; reason: string }>> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const status = entry.verification?.status;
    if (status === "verified" || status === "partial") throw new UserFacingError("This role already has an employer confirmation.");
    const contactError = employerContactError(input.email, input.consent);
    if (contactError) throw new UserFacingError(contactError);
    const secret = createVerificationSecret();
    const now = new Date();
    entry.verification = {
      status: "requested",
      method: "external_link",
      requestedAt: now.toISOString(),
      requestId: newId("evr"),
      tokenHash: secret.tokenHash,
      expiresAt: new Date(now.getTime() + REQUEST_TTL_DAYS * 86_400_000).toISOString(),
      contactEmail: input.email.trim().toLowerCase(),
      contactName: input.contactName.trim().slice(0, 80) || undefined,
      nominatedAuthority: input.authority === "owner" || input.authority === "hr" || input.authority === "manager" ? input.authority : undefined,
      contactRole: input.contactRole?.trim().slice(0, 80) || undefined,
      consentAt: now.toISOString(),
      reminderCount: 0,
      emailDelivery: "not_configured",
      evidence: entry.verification?.evidence,
    };
    entry.source = entry.verification.evidence ? "evidence_uploaded" : "self_reported";
    candidate.profileUpdatedAt = now.toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.verification_requested", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    if (candidate.userId) {
      notify({ userId: candidate.userId, kind: "system", title: "Employment verification requested", body: `${entry.title} is waiting on the employer. Email is not configured, so use the link in employment verification if you need to pass it on.`, href: `/candidate/verify/employment/${entry.id}` });
    }
    await persistOwn(candidate);
    return { link: `/verify-employment/${secret.token}`, ...externalEmailAvailability() };
  });
}

export async function resendEmploymentVerification(experienceId: string): Promise<ActionResult<{ link: string; emailed: false; reason: string }>> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const verification = entry.verification;
    if (verification?.status !== "requested" || !verification.contactEmail) throw new UserFacingError("There is no open request to resend.");
    if ((verification.reminderCount ?? 0) >= MAX_REMINDERS) throw new UserFacingError("This request has already been resent. You can upload evidence instead of sending another reminder.");
    const secret = createVerificationSecret();
    const now = new Date();
    verification.tokenHash = secret.tokenHash;
    verification.requestId = newId("evr");
    verification.expiresAt = new Date(now.getTime() + REQUEST_TTL_DAYS * 86_400_000).toISOString();
    verification.reminderCount = (verification.reminderCount ?? 0) + 1;
    verification.emailDelivery = "not_configured";
    candidate.profileUpdatedAt = now.toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.verification_resent", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    await persistOwn(candidate);
    return { link: `/verify-employment/${secret.token}`, ...externalEmailAvailability() };
  });
}

export async function withdrawEmploymentVerification(experienceId: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const status = entry.verification?.status;
    if (status !== "requested" && status !== "pending") throw new UserFacingError("There is no open verification request on this role.");
    const evidence = entry.verification?.evidence;
    entry.verification = { status: "revoked", requestedAt: entry.verification?.requestedAt, method: entry.verification?.method };
    entry.source = "self_reported";
    if (evidence?.storageKey.startsWith(`${candidate.id}/`)) deleteStoredDocument(evidence.storageKey);
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.verification_withdrawn", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    await persistOwn(candidate);
    return undefined;
  });
}

export async function hideEmploymentVerification(experienceId: string, hidden: boolean): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (entry.verification?.status !== "verified" && entry.verification?.status !== "partial") throw new UserFacingError("Only a confirmed role can be hidden.");
    entry.verification.hiddenFromShare = hidden;
    candidate.profileUpdatedAt = new Date().toISOString();
    await persistOwn(candidate);
    return undefined;
  });
}

export async function uploadExperienceEvidence(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const experienceId = String(form.get("experienceId") ?? "");
    const file = form.get("file");
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose a PDF or a screenshot to upload.");
    if (entry.verification?.status === "verified") throw new UserFacingError("This role is already verified.");
    let stored;
    try {
      stored = await storeQualificationEvidence(file, candidate.id);
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
    entry.verification = {
      status: "pending",
      method: "evidence",
      requestedAt: entry.verification?.requestedAt ?? new Date().toISOString(),
      requestId: entry.verification?.requestId,
      evidence: { ...stored, uploadedAt: new Date().toISOString() },
    };
    entry.source = "evidence_uploaded";
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.evidence_uploaded", targetType: "candidate", targetId: candidate.id, detail: `${entry.id} pending review` });
    await persistOwn(candidate);
    return undefined;
  });
}

/** An authorised manager confirms a role that already belongs to their organisation. They cannot edit the profile. */
export async function confirmEmployment(candidateId: string, experienceId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("employees:view");
    const candidate = await loadCandidateRecord(candidateId);
    if (!candidate) throw new UserFacingError("That profile could not be found.");
    if (candidate.userId && candidate.userId === ctx.user.id) throw new UserFacingError("You can't confirm your own employment.");
    const employee = await employedHere(ctx.org.id, candidate.id);
    if (!employee) throw new UserFacingError("You can only confirm someone who is already employed here.");
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (!employerNameMatches(ctx.org.name, entry.employer)) throw new UserFacingError("This role is not recorded at your organisation.");
    entry.verification = {
      status: "verified",
      method: "matchbase_employer",
      requestedAt: entry.verification?.requestedAt,
      verifiedAt: new Date().toISOString(),
      verifiedByUserId: ctx.user.id,
      verifiedByName: ctx.user.name,
      hiddenFromShare: entry.verification?.hiddenFromShare,
    };
    entry.source = "employer_confirmed";
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "employment.verified", targetType: "candidate", targetId: candidate.id, detail: `${entry.title} confirmed, profile text unchanged` });
    if (candidate.userId) {
      notify({
        userId: candidate.userId,
        kind: "system",
        title: `${ctx.org.name} confirmed a role`,
        body: `${entry.title} is marked verified. You can hide that confirmation from your shareable profile.`,
        href: `/candidate/verify/employment/${entry.id}`,
      });
    }
    await persistManaged(candidate);
    return undefined;
  });
}

/** Offers skills already written on the employment or named in the role. The candidate must accept each one. */
export async function offerConfirmedSkills(candidateId: string, experienceId: string, names: string[]): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("employees:view");
    const candidate = await loadCandidateRecord(candidateId);
    if (!candidate) throw new UserFacingError("That profile could not be found.");
    if (candidate.userId && candidate.userId === ctx.user.id) throw new UserFacingError("You can't confirm your own skills.");
    const employee = await employedHere(ctx.org.id, candidate.id);
    if (!employee) throw new UserFacingError("You can only confirm skills for someone employed here.");
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (!employerNameMatches(ctx.org.name, entry.employer)) throw new UserFacingError("This role is not recorded at your organisation.");
    const allowed = new Set(
      [...employee.skills, ...(entry.skills ?? []), ...suggestSkillsFromText(`${entry.responsibilities}\n${entry.achievements ?? ""}`)].map((skill) => skill.toLowerCase()),
    );
    const chosen = names.map((name) => name.trim()).filter((name) => allowed.has(name.toLowerCase()));
    if (chosen.length === 0) throw new UserFacingError("Choose a skill already written on this role or this employment.");
    candidate.skillOffers ??= [];
    for (const name of chosen) {
      const open = candidate.skillOffers.find((offer) => offer.experienceId === entry.id && offer.name.toLowerCase() === name.toLowerCase() && !offer.acceptedAt && !offer.declinedAt);
      if (open) continue;
      candidate.skillOffers.push({
        id: newId("sko"),
        name,
        experienceId: entry.id,
        orgId: ctx.org.id,
        confirmedByUserId: ctx.user.id,
        confirmedByName: ctx.user.name,
        at: new Date().toISOString(),
      });
    }
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "skills.offered", targetType: "candidate", targetId: candidate.id, detail: chosen.join(", ") });
    if (candidate.userId) {
      notify({
        userId: candidate.userId,
        kind: "system",
        title: `${ctx.org.name} confirmed skills`,
        body: "Review them on your profile. Nothing is added until you accept.",
        href: "/candidate/profile",
      });
    }
    await persistManaged(candidate);
    return undefined;
  });
}

export async function decideSkillOffer(offerId: string, accept: boolean): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const offer = (candidate.skillOffers ?? []).find((item) => item.id === offerId);
    if (!offer || offer.acceptedAt || offer.declinedAt) throw new UserFacingError("That confirmation is no longer open.");
    if (accept) {
      offer.acceptedAt = new Date().toISOString();
      if (!candidate.skills.some((skill) => skill.toLowerCase() === offer.name.toLowerCase())) candidate.skills.push(offer.name);
      const entry = candidate.experience.find((item) => item.id === offer.experienceId);
      if (entry && !entry.skills?.some((skill) => skill.toLowerCase() === offer.name.toLowerCase())) {
        entry.skills = [...(entry.skills ?? []), offer.name];
      }
    } else {
      offer.declinedAt = new Date().toISOString();
    }
    candidate.profileUpdatedAt = new Date().toISOString();
    await persistOwn(candidate);
    return undefined;
  });
}

export async function disputeEmploymentVerification(experienceId: string, note: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const status = entry.verification?.status;
    if (status !== "verified" && status !== "partial" && status !== "documents_reviewed" && status !== "unable_to_verify") {
      throw new UserFacingError("There is no completed result to dispute.");
    }
    const text = note.trim();
    if (text.length < 8) throw new UserFacingError("Describe what is incorrect.");
    entry.verification = { ...entry.verification, status: "disputed", disputeNote: text.slice(0, 500), tokenHash: undefined };
    entry.source = "self_reported";
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.verification_disputed", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    await persistOwn(candidate);
    return undefined;
  });
}

export async function reviewEmploymentEvidence(candidateId: string, experienceId: string, decision: "documents_reviewed" | "unable_to_verify"): Promise<ActionResult> {
  return run(async () => {
    const session = await getSessionUser();
    if (session?.user.platformRole !== "platform_admin") throw new UserFacingError("Only a Matchbase platform admin can review employment evidence.");
    const candidate = await loadCandidateRecord(candidateId);
    if (!candidate) throw new UserFacingError("That profile could not be found.");
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (entry.verification?.method !== "evidence" || entry.verification.status !== "pending" || !entry.verification.evidence) {
      throw new UserFacingError("This file is not waiting for review.");
    }
    entry.verification = { ...entry.verification, status: decision, verifiedAt: new Date().toISOString(), verifiedByUserId: session.user.id, tokenHash: undefined };
    entry.source = "evidence_uploaded";
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: session.user.id, action: decision === "documents_reviewed" ? "employment.documents_reviewed" : "employment.evidence_unable", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    if (candidate.userId) {
      notify({
        userId: candidate.userId,
        kind: "system",
        title: decision === "documents_reviewed" ? "Employment evidence was reviewed" : "Employment evidence could not be accepted",
        body: decision === "documents_reviewed" ? `${entry.title} is marked documents reviewed. That is not an employer confirmation.` : `${entry.title} could not be confirmed from the file you uploaded.`,
        href: `/candidate/verify/employment/${entry.id}`,
      });
    }
    await persistManaged(candidate);
    return undefined;
  });
}

interface VerificationPortal {
  state: "invalid" | "expired" | "closed" | "open";
  candidateFirstName?: string;
  title?: string;
  employer?: string;
  startDate?: string;
  endDate?: string;
}

/** Resolves an external link. An expired open request is closed so it cannot be completed later. */
export async function loadVerificationPortal(token: string): Promise<VerificationPortal> {
  const found = await findVerification(token);
  if (!found) return { state: "invalid" };
  const { candidate, entry } = found;
  const verification = entry.verification;
  if (!verification || verification.status !== "requested") return { state: "closed" };
  if (verification.expiresAt && Date.parse(verification.expiresAt) < Date.now()) {
    verification.status = "expired";
    verification.tokenHash = undefined;
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: "system", action: "employment.verification_expired", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    await persistManaged(candidate);
    return { state: "expired" };
  }
  return {
    state: "open",
    candidateFirstName: candidate.fullName.split(" ")[0] || "A candidate",
    title: entry.title,
    employer: entry.employer,
    startDate: entry.startDate,
    endDate: entry.endDate,
  };
}

export async function respondToEmploymentVerification(
  token: string,
  input: { name: string; authority: VerifierAuthority; authorised: boolean; workedThere: boolean; dispute: boolean; title: string; startDate: string; endDate?: string; employmentType?: string },
): Promise<ActionResult> {
  return run(async () => {
    const found = await findVerification(token);
    if (!found) throw new UserFacingError("This link is invalid or has expired.");
    const { candidate, entry } = found;
    const verification = entry.verification;
    if (!verification || verification.status !== "requested") throw new UserFacingError("This request has been withdrawn or already answered.");
    if (verification.expiresAt && Date.parse(verification.expiresAt) < Date.now()) throw new UserFacingError("This link is invalid or has expired.");
    const name = input.name.trim();
    if (name.length < 2) throw new UserFacingError("Enter your name.");
    const session = await getSessionUser();
    if (isSelfVerification(session?.user.id, candidate.userId)) throw new UserFacingError("You can't confirm your own employment.");
    const decision = decideExternalVerification(input);
    const now = new Date().toISOString();
    entry.verification = {
      ...verification,
      status: decision.status,
      method: "external_link",
      tokenHash: undefined,
      verifiedAt: now,
      verifiedByName: name.slice(0, 80),
      confirmerRole: input.authority,
      authority: input.authorised ? input.authority : undefined,
      confirmed: decision.confirmed,
    };
    entry.source = decision.status === "verified" || decision.status === "partial" ? "employer_confirmed" : "self_reported";
    candidate.profileUpdatedAt = now;
    audit({
      actorId: "system",
      action: decision.status === "verified" || decision.status === "partial" ? "employment.verified_external" : "employment.unable_to_verify",
      targetType: "candidate",
      targetId: candidate.id,
      detail: entry.id,
    });
    if (candidate.userId) {
      const confirmed = decision.status === "verified" || decision.status === "partial";
      notify({
        userId: candidate.userId,
        kind: "system",
        title: confirmed ? "An employer responded about a role" : "A role could not be confirmed",
        body: confirmed ? `${entry.title} now shows what the employer confirmed. This does not rate you as an employee.` : `${entry.title} was not confirmed. It stays on your profile as experience you reported.`,
        href: `/candidate/verify/employment/${entry.id}`,
      });
    }
    await persistManaged(candidate);
    return undefined;
  });
}

/** Corrects one role before, or instead of, an employer confirmation. A material change clears a previous confirmation. */
export async function updateEmploymentForVerification(
  experienceId: string,
  input: { employer: string; title: string; startDate: string; endDate?: string },
): Promise<ActionResult<{ reverify: boolean }>> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const employer = input.employer.trim();
    const title = input.title.trim();
    const startDate = input.startDate.trim();
    const endDate = input.endDate?.trim() || undefined;
    if (employer.length < 2 || title.length < 2 || startDate.length < 8) throw new UserFacingError("Enter the employer, job title and start date.");
    if (endDate && endDate < startDate) throw new UserFacingError("The end date is before the start date.");
    const material =
      employer !== entry.employer || title !== entry.title || startDate.slice(0, 10) !== entry.startDate.slice(0, 10) || (endDate?.slice(0, 10) || "") !== (entry.endDate?.slice(0, 10) || "");
    const confirmed = entry.verification?.status === "verified" || entry.verification?.status === "partial";
    entry.employer = employer.slice(0, 120);
    entry.title = title.slice(0, 120);
    entry.startDate = startDate.slice(0, 10);
    entry.endDate = endDate?.slice(0, 10);
    let reverify = false;
    if (material && confirmed) {
      entry.verification = { status: "self_reported" };
      entry.source = "self_reported";
      reverify = true;
    }
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.details_corrected", targetType: "candidate", targetId: candidate.id, detail: reverify ? `${entry.id} confirmation cleared` : entry.id });
    await persistOwn(candidate);
    return { reverify };
  });
}

async function findVerification(token: string) {
  const candidates = dataMode() === "supabase" ? await listLiveCandidates() : db().candidates;
  const legacy = verifyToken(EMPLOYMENT_VERIFY_PURPOSE, token);
  if (legacy) {
    const [candidateId, experienceId, requestId] = legacy.split(":");
    const candidate = candidates.find((item) => item.id === candidateId);
    const entry = candidate?.experience.find((item) => item.id === experienceId && item.verification?.requestId === requestId);
    if (candidate && entry) return { candidate, entry };
  }
  for (const candidate of candidates) {
    for (const entry of candidate.experience) {
      const hash = entry.verification?.tokenHash;
      if (hash && verificationSecretsMatch(hash, token)) return { candidate, entry };
    }
  }
  return null;
}

