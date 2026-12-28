"use server";

import { revalidatePath } from "next/cache";

import type { AnswerValue, ApplicationDocument, Job } from "@/lib/domain/types";
import { answersToFacts, mergeProfileFacts, profileToFacts, validateAnswers, visibleQuestions } from "@/lib/forms/questions";
import { APPLICANT_STATUS_PURPOSE, verifyToken } from "@/server/auth/tokens";
import { getSessionUser, requireCandidate } from "@/server/auth/session";
import { syncBetaReminders } from "@/server/beta/mode";
import { dataMode, getHiringRepo } from "@/server/db";
import { getPublicJobById } from "@/server/queries/hiring-data";
import { commit } from "@/server/demo/store";
import { ApplicationError, jobOpenForApplications, submitApplication } from "@/server/services/applications";
import { answerClarification, declineClarification } from "@/server/services/clarifications";
import { copyStoredDocument, storeDocument, UploadError } from "@/server/services/storage";
import { newId } from "@/server/util/ids";
import { instantShortlist } from "@/server/services/autopilot-instant";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

export type ApplyResult = ActionResult<{ applicationId: string; statusUrl?: string; questionsAsked: number; bookingPath?: string }> & { fieldErrors?: Record<string, string> };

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
 * Public hosted application form (accountless). Matchbase now requires an
 * account to apply, so this refuses anyone who isn't signed in as a
 * candidate; signed-in applicants are sent through applyWithProfile.
 */
export async function submitHostedApplication(form: FormData): Promise<ApplyResult> {
  const session = await getSessionUser();
  if (!session?.user.candidateId) return { ok: false, error: "Sign up or sign in to apply. It takes a minute, and you can track your application and book interviews in the app." };
  return applyWithProfile(form);
}

/** Signed-in candidates apply with their reusable profile plus the job's form answers. */
export async function applyWithProfile(form: FormData): Promise<ApplyResult> {
  const { candidate } = await requireCandidate();
  // The applicant is signed in and the job is a public, open advert (checked below and in submitApplication).
  // Applications, their questions and documents are written by the server: applicants can't insert them directly.
  const repo = dataMode() === "demo" ? getHiringRepo() : (await import("@/server/db/supabase-hiring-repo")).createSupabaseHiringRepo({ useServiceRole: true });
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
  // A required résumé with none saved and none attached: show it on the résumé question, like any other required answer.
  const resumeQ = visibleQuestions(job.questions, validated.value).find((q) => q.type === "file");
  const posted = form.get("file");
  const hasUpload = posted instanceof File && posted.size > 0 && form.get("resumeChoice") !== "";
  const choosingSaved = form.get("resumeChoice") === "saved" || (form.get("resumeChoice") === null && !!candidate.resume);
  if (resumeQ?.required && !hasUpload && !(choosingSaved && candidate.resume)) {
    const msg = candidate.resume ? "Choose your saved résumé or attach a file." : "Attach your résumé to apply. You can add one to your profile, and it's used for every job that asks.";
    return { ok: false, error: msg, fieldErrors: { [resumeQ.id]: msg } };
  }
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
      repo,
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
    const bookingPath = (await instantShortlist(job, result.application)) ?? undefined;
    return { applicationId: result.application.id, questionsAsked: result.clarifications.length, bookingPath };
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
