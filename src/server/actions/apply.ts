"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AnswerValue, ApplicationDocument, ApplicationSource, Candidate, Job } from "@/lib/domain/types";
import { emptyAvailability } from "@/lib/domain/time";
import { answersToFacts, mergeProfileFacts, profileToFacts, validateAnswers, visibleQuestions } from "@/lib/forms/questions";
import { APPLICANT_STATUS_PURPOSE, createToken, verifyToken } from "@/server/auth/tokens";
import { requireCandidate } from "@/server/auth/session";
import { syncBetaReminders } from "@/server/beta/mode";
import { dataMode, getHiringRepo } from "@/server/db";
import { getPublicJobById, getPublicJobBySlug } from "@/server/queries/hiring-data";
import { commit, db } from "@/server/demo/store";
import { ApplicationError, jobOpenForApplications, submitApplication } from "@/server/services/applications";
import { answerClarification, declineClarification } from "@/server/services/clarifications";
import { copyStoredDocument, storeDocument, UploadError } from "@/server/services/storage";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";
import { sharedRateLimit } from "@/server/util/shared-rate-limit";
import { MIN_FORM_FILL_MS, verifyHumanToken } from "@/server/util/human-check";
import { run, UserFacingError, type ActionResult } from "./result";

export type ApplyResult = ActionResult<{ applicationId: string; statusUrl?: string; questionsAsked: number }> & { fieldErrors?: Record<string, string> };

const PUBLIC_SOURCES: ApplicationSource[] = ["hosted_form", "qr_code", "website", "seek", "indeed", "linkedin", "referral"];

const contactSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(120),
  email: z.email("Enter a valid email address").max(200),
  phone: z.string().trim().max(40).optional(),
});

function parseAnswers(raw: FormDataEntryValue | null): Record<string, unknown> {
  if (typeof raw !== "string" || raw.length > 200_000) throw new UserFacingError("The form couldn't be read. Please try again.");
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw new UserFacingError("The form couldn't be read. Please try again.");
  }
}

function resumeDocument(fileName: string, stored: { storageKey: string; mimeType: string; sizeBytes: number }): ApplicationDocument {
  return { id: newId("doc"), kind: "resume", fileName, uploadedAt: new Date().toISOString(), ...stored };
}

async function collectDocuments(job: Job, form: FormData, answers: Record<string, AnswerValue>, saved?: ApplicationDocument): Promise<ApplicationDocument[]> {
  const open = jobOpenForApplications(job);
  if (!open.open) throw new UserFacingError(open.reason);
  const file = form.get("file");
  const uploaded = file instanceof File && file.size > 0 ? file : null;
  const fileQ = visibleQuestions(job.questions, answers).find((q) => q.type === "file");
  const rawChoice = form.get("resumeChoice");
  const choice = rawChoice === "saved" || rawChoice === "upload" || rawChoice === "" ? rawChoice : null;
  const couldNotAttach = "Your saved resume couldn't be attached. Upload it again from your profile, or attach a file here.";

  if (choice === "saved") {
    if (!saved) throw new UserFacingError(couldNotAttach);
    const copied = await copyStoredDocument(saved.storageKey, { orgId: job.orgId });
    if (!copied) throw new UserFacingError(couldNotAttach);
    return [resumeDocument(saved.fileName, copied)];
  }

  if (uploaded && fileQ && choice !== "") {
    try {
      const stored = await storeDocument(uploaded, { orgId: job.orgId });
      return [resumeDocument(stored.fileName, stored)];
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
  }

  // Older profile applies omit resumeChoice and still copy the profile resume when no file was posted.
  if (choice === null && saved) {
    const copied = await copyStoredDocument(saved.storageKey, { orgId: job.orgId });
    if (copied) return [resumeDocument(saved.fileName, copied)];
    if (fileQ?.required) throw new UserFacingError(couldNotAttach);
  }

  if (fileQ?.required) throw new UserFacingError("Please attach your resume.");
  return [];
}

function wrapErrors<T>(fn: () => Promise<T>) {
  return run(async () => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ApplicationError) throw new UserFacingError(err.message);
      throw err;
    }
  });
}

/**
 * Public hosted application form. No account is required. The applicant gets
 * a private status link for follow-up questions; their record stays private
 * to this employer and is never added to the marketplace.
 */
export async function submitHostedApplication(form: FormData): Promise<ApplyResult> {
  const slug = String(form.get("slug") ?? "");
  // Candidates cannot read the jobs table directly; the public advert view exposes open jobs.
  const advert = await getPublicJobBySlug(slug);
  const job = advert?.job;
  if (!job) return { ok: false, error: "This job could not be found." };

  // Bot checks. People never see the trap field, and nobody fills in a whole
  // application in under three seconds. Neither message says which check failed.
  if (String(form.get("company_website") ?? "").trim()) return { ok: false, error: "We couldn't submit this application. Please try again." };
  const startedAt = Number(form.get("startedAt"));
  if (Number.isFinite(startedAt) && startedAt > 0 && Date.now() - startedAt < MIN_FORM_FILL_MS) {
    return { ok: false, error: "That was quick! Please check your answers, then submit again." };
  }

  const contact = contactSchema.safeParse({
    fullName: form.get("fullName"),
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    phone: form.get("phone") || undefined,
  });
  const fieldErrors: Record<string, string> = {};
  if (!contact.success) for (const i of contact.error.issues) fieldErrors[String(i.path[0])] = i.message;
  if (form.get("consent") !== "on") fieldErrors.consent = "Please agree so the employer can process your application.";

  let answers: Record<string, unknown>;
  try {
    answers = parseAnswers(form.get("answers"));
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  const validated = validateAnswers(job.questions, answers);
  if (!validated.ok) Object.assign(fieldErrors, validated.errors);
  if (Object.keys(fieldErrors).length || !contact.success || !validated.ok) return { ok: false, error: "Please check the highlighted fields.", fieldErrors };

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!(await verifyHumanToken(String(form.get("humanToken") ?? ""), ip))) {
    return { ok: false, error: "Please complete the \"verify you're human\" check, then submit again." };
  }
  // Counted across every server copy. 20 per connection allows for shared
  // networks (a uni, a venue) without letting one script flood the job.
  if (!(await sharedRateLimit(`apply:ip:${ip}`, 20, 10 * 60_000)) || !(await sharedRateLimit(`apply:email:${contact.data.email}`, 5, 60 * 60_000))) {
    return { ok: false, error: "Too many applications from this connection. Please wait a few minutes and try again." };
  }

  return wrapErrors(async () => {
    const repo = getHiringRepo();
    // Before anything is stored: a second try with the same email changes nothing.
    if (await repo.hasApplicationForEmail(job.id, contact.data.email)) {
      throw new ApplicationError("You've already applied for this job with this email address.");
    }
    const orgName = advert?.orgName ?? "employer";
    const documents = await collectDocuments(job, form, validated.value);
    const now = new Date();
    const facts = answersToFacts(job, job.questions, validated.value, now);
    const followUps = form.get("followUps") === "on";
    const at = now.toISOString();
    const candidate: Candidate = {
      id: newId("cand"),
      fullName: contact.data.fullName,
      preferredName: contact.data.fullName.split(/\s+/)[0],
      email: contact.data.email,
      phone: contact.data.phone,
      location: { lat: 0, lng: 0, label: "Not provided", city: "", country: "" },
      headline: "",
      summary: "",
      searchStatus: "actively_looking",
      experience: [],
      skills: facts.skills?.value.kind === "choices" ? facts.skills.value.value : [],
      qualifications: [],
      yearsExperience: facts.years_experience?.value.kind === "number" ? facts.years_experience.value.value : 0,
      availability: facts.availability?.value.kind === "availability" ? facts.availability.value.value : emptyAvailability(),
      preferences: { desiredTitles: [], industries: [], employmentTypes: [], arrangements: [], preferredLocations: [], willingToRelocate: false },
      marketplace: { discoverable: false, paused: false, hiddenOrgIds: [] },
      consents: [
        { id: newId("con"), type: "application_processing", granted: true, at, context: `Applied to ${job.title} at ${orgName}` },
        { id: newId("con"), type: "clarification_messages", granted: followUps, at, context: `Follow-up questions about the ${job.title} application` },
      ],
      notificationPrefs: { inApp: false, email: false, clarificationRequests: followUps, invitations: false, jobRecommendations: false, maxClarificationsPerWeek: 3 },
      profileUpdatedAt: at,
      availabilityUpdatedAt: at,
      salaryUpdatedAt: at,
      createdAt: at,
      applicantOnly: true,
      isDemo: false,
    };
    await repo.upsertCandidate(candidate);
    const rawSource = String(form.get("source") ?? "hosted_form");
    const source = PUBLIC_SOURCES.find((s) => s === rawSource) ?? "hosted_form";
    let result;
    try {
      result = await submitApplication({ job, candidate, facts, answers: validated.value, source, documents });
    } catch (err) {
      // Best-effort: leave orphan applicant-only candidate rather than inventing deletes under RLS.
      if (dataMode() === "demo") {
        const state = db();
        const idx = state.candidates.indexOf(candidate);
        if (idx >= 0) state.candidates.splice(idx, 1);
      }
      throw err;
    }
    const token = createToken(APPLICANT_STATUS_PURPOSE, result.application.id);
    return { applicationId: result.application.id, statusUrl: `/status/${token}`, questionsAsked: result.clarifications.length };
  });
}

/** Signed-in candidates apply with their reusable profile plus the job's form answers. */
export async function applyWithProfile(form: FormData): Promise<ApplyResult> {
  const { candidate } = await requireCandidate();
  const repo = getHiringRepo();
  const advert = await getPublicJobById(String(form.get("jobId") ?? ""));
  const job = advert?.job;
  if (!job) return { ok: false, error: "This job could not be found." };
  let answers: Record<string, unknown>;
  try {
    answers = parseAnswers(form.get("answers"));
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  const validated = validateAnswers(job.questions, answers);
  if (!validated.ok) return { ok: false, error: "Please check the highlighted questions.", fieldErrors: validated.errors };
  return wrapErrors(async () => {
    const documents = await collectDocuments(job, form, validated.value, candidate.resume);
    const now = new Date();
    const facts = mergeProfileFacts(profileToFacts(candidate), answersToFacts(job, job.questions, validated.value, now, candidate.availability));
    const invitations = await repo.listInvitations({ candidateId: candidate.id });
    const invitation = invitations.find((i) => i.jobId === job.id && (i.status === "pending" || i.status === "info_requested"));
    const result = await submitApplication({
      job,
      candidate,
      facts,
      answers: validated.value,
      source: invitation ? "marketplace_invite" : "hosted_form",
      documents,
    });
    const orgName = advert?.orgName;
    candidate.consents.push({
      id: newId("con"),
      type: "application_processing",
      granted: true,
      at: now.toISOString(),
      context: `Applied to ${job.title} at ${orgName ?? "employer"}`,
    });
    await repo.upsertCandidate(candidate);
    if (invitation) {
      invitation.status = "accepted";
      invitation.respondedAt = now.toISOString();
      await repo.upsertInvitation(invitation);
    }
    if (dataMode() === "demo" && candidate.userId) await syncBetaReminders(candidate.userId, candidate);
    if (dataMode() === "demo") commit();
    revalidatePath("/candidate", "layout");
    return { applicationId: result.application.id, questionsAsked: result.clarifications.length };
  });
}

async function applicationFromToken(token: string) {
  const appId = verifyToken(APPLICANT_STATUS_PURPOSE, token);
  const app = appId ? await getHiringRepo().getApplicationById(appId) : null;
  if (!app) throw new UserFacingError("This link is invalid or has expired.");
  return app;
}

/** Answer a follow-up question through an applicant's private status link (no account). */
export async function answerViaStatusLink(token: string, clarificationId: string, value: string | number | boolean): Promise<ActionResult> {
  return run(async () => {
    if (!rateLimit(`status:${token.slice(0, 24)}`, 30, 10 * 60_000).ok) throw new UserFacingError("Too many attempts. Please wait a few minutes.");
    const app = await applicationFromToken(token);
    const clar = await getHiringRepo().getClarificationById(clarificationId);
    if (!clar || clar.applicationId !== app.id) throw new UserFacingError("This question could not be found.");
    await answerClarification({ clarificationId: clar.id, candidateId: app.candidateId, value });
    revalidatePath(`/status/${token}`);
    return undefined;
  });
}

export async function declineViaStatusLink(token: string, clarificationId: string): Promise<ActionResult> {
  return run(async () => {
    const app = await applicationFromToken(token);
    const clar = await getHiringRepo().getClarificationById(clarificationId);
    if (!clar || clar.applicationId !== app.id) throw new UserFacingError("This question could not be found.");
    await declineClarification({ clarificationId: clar.id, candidateId: app.candidateId });
    revalidatePath(`/status/${token}`);
    return undefined;
  });
}
