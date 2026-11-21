"use server";

import { revalidatePath } from "next/cache";
import { employerNameMatches } from "@/lib/profile/passport";
import { suggestSkillsFromText } from "@/lib/profile/skill-suggestions";
import type { ExperienceEntry } from "@/lib/domain/types";
import { createToken, EMPLOYMENT_VERIFY_PURPOSE, verifyToken } from "@/server/auth/tokens";
import { getSessionUser, requireCandidate, requireEmployer } from "@/server/auth/session";
import { audit, notify } from "@/server/services/audit";
import { commit, db } from "@/server/demo/store";
import { deleteStoredDocument, storeQualificationEvidence, UploadError } from "@/server/services/storage";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

function touch(candidateId: string) {
  commit();
  revalidatePath("/candidate", "layout");
  revalidatePath("/employer/candidates", "layout");
  revalidatePath(`/employer/candidates/${candidateId}`, "layout");
}

function entryOrThrow(entries: ExperienceEntry[], experienceId: string) {
  const entry = entries.find((item) => item.id === experienceId);
  if (!entry) throw new UserFacingError("That role is no longer on the profile.");
  return entry;
}

/** Creates a signed link. Email is not sent. */
export async function requestEmploymentVerification(experienceId: string): Promise<ActionResult<string>> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const status = entry.verification?.status;
    if (status === "verified") throw new UserFacingError("This role is already verified.");
    if (status === "requested" && entry.verification?.requestId) {
      return linkFor(candidate.id, entry.id, entry.verification.requestId);
    }
    const requestId = newId("evr");
    entry.verification = { status: "requested", method: "external_link", requestedAt: new Date().toISOString(), requestId };
    entry.source = "self_reported";
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.verification_requested", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    touch(candidate.id);
    return linkFor(candidate.id, entry.id, requestId);
  });
}

export async function withdrawEmploymentVerification(experienceId: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    const status = entry.verification?.status;
    if (status !== "requested" && status !== "pending") throw new UserFacingError("There is no open verification request on this role.");
    const evidence = entry.verification?.evidence;
    entry.verification = undefined;
    entry.source = "self_reported";
    if (evidence?.storageKey.startsWith(`${candidate.id}/`)) deleteStoredDocument(evidence.storageKey);
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({ actorId: candidate.userId ?? candidate.id, action: "employment.verification_withdrawn", targetType: "candidate", targetId: candidate.id, detail: entry.id });
    touch(candidate.id);
    return undefined;
  });
}

export async function hideEmploymentVerification(experienceId: string, hidden: boolean): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (entry.verification?.status !== "verified") throw new UserFacingError("Only a confirmed role can be hidden.");
    entry.verification.hiddenFromShare = hidden;
    candidate.profileUpdatedAt = new Date().toISOString();
    touch(candidate.id);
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
    touch(candidate.id);
    return undefined;
  });
}

/** An authorised manager confirms a role that already belongs to their organisation. They cannot edit the profile. */
export async function confirmEmployment(candidateId: string, experienceId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("employees:view");
    const state = db();
    const candidate = state.candidates.find((item) => item.id === candidateId);
    if (!candidate) throw new UserFacingError("That profile could not be found.");
    if (candidate.userId && candidate.userId === ctx.user.id) throw new UserFacingError("You can't confirm your own employment.");
    const employee = (state.employees ?? []).find((item) => item.orgId === ctx.org.id && item.candidateId === candidate.id && item.status === "active");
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
        href: "/candidate/profile",
      });
    }
    touch(candidate.id);
    return undefined;
  });
}

/** Offers skills already written on the employment or named in the role. The candidate must accept each one. */
export async function offerConfirmedSkills(candidateId: string, experienceId: string, names: string[]): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("employees:view");
    const state = db();
    const candidate = state.candidates.find((item) => item.id === candidateId);
    if (!candidate) throw new UserFacingError("That profile could not be found.");
    if (candidate.userId && candidate.userId === ctx.user.id) throw new UserFacingError("You can't confirm your own skills.");
    const employee = (state.employees ?? []).find((item) => item.orgId === ctx.org.id && item.candidateId === candidate.id && item.status === "active");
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
    touch(candidate.id);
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
    touch(candidate.id);
    return undefined;
  });
}

export async function respondToEmploymentVerification(token: string, input: { name: string; role: string; confirm: boolean }): Promise<ActionResult> {
  return run(async () => {
    const subject = verifyToken(EMPLOYMENT_VERIFY_PURPOSE, token);
    if (!subject) throw new UserFacingError("This link is invalid or has expired.");
    const [candidateId, experienceId, requestId] = subject.split(":");
    if (!candidateId || !experienceId || !requestId) throw new UserFacingError("This link is invalid or has expired.");
    const name = input.name.trim();
    const role = input.role.trim();
    if (name.length < 2 || role.length < 2) throw new UserFacingError("Enter your name and your role.");
    const state = db();
    const candidate = state.candidates.find((item) => item.id === candidateId);
    if (!candidate) throw new UserFacingError("This link is no longer active.");
    const session = await getSessionUser();
    if (session && candidate.userId && session.user.id === candidate.userId) throw new UserFacingError("You can't confirm your own employment.");
    const entry = entryOrThrow(candidate.experience, experienceId);
    if (entry.verification?.requestId !== requestId || entry.verification.status === "verified") throw new UserFacingError("This request has been withdrawn or already answered.");
    if (input.confirm) {
      entry.verification = {
        status: "verified",
        method: "external_link",
        requestedAt: entry.verification.requestedAt,
        requestId,
        verifiedAt: new Date().toISOString(),
        verifiedByName: name.slice(0, 80),
        confirmerRole: role.slice(0, 80),
      };
      entry.source = "employer_confirmed";
    } else {
      entry.verification = {
        status: "unable_to_verify",
        method: "external_link",
        requestedAt: entry.verification.requestedAt,
        requestId,
        verifiedByName: name.slice(0, 80),
        confirmerRole: role.slice(0, 80),
      };
    }
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({
      actorId: "system",
      action: input.confirm ? "employment.verified_external" : "employment.unable_to_verify",
      targetType: "candidate",
      targetId: candidate.id,
      detail: `${entry.id} by ${name.slice(0, 80)}, ${role.slice(0, 80)}`,
    });
    if (candidate.userId) {
      notify({
        userId: candidate.userId,
        kind: "system",
        title: input.confirm ? "A role was confirmed" : "A role could not be confirmed",
        body: input.confirm ? `${entry.title} is now verified.` : `${entry.title} was marked unable to verify. It stays on your profile as experience you reported.`,
        href: "/candidate/profile",
      });
    }
    touch(candidate.id);
    return undefined;
  });
}

function linkFor(candidateId: string, experienceId: string, requestId: string) {
  const token = createToken(EMPLOYMENT_VERIFY_PURPOSE, `${candidateId}:${experienceId}:${requestId}`, 30);
  return `/verify-employment/${token}`;
}
