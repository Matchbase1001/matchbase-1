import "server-only";
import { brand } from "@/config/brand";
import { checkLimit, getPlan, hasFeature, subscriptionGrantsAccess, type EntitlementCheck } from "@/lib/billing/plans";
import type { AnswerValue, Application, ApplicationDocument, ApplicationSource, Candidate, ClarificationRequest, Facts, Job, MatchResult } from "@/lib/domain/types";
import { dataMode, getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { emitOrgMemberNotifications, recordAuditEvent } from "./notifications";
import { ClarificationError, moveStage, requestClarifications } from "./clarifications";
import { upsertMatch } from "./matching";

export class ApplicationError extends Error {}

function monthStart() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

function orgPlan(orgId: string) {
  const state = db();
  const sub = state.subscriptions.find((s) => s.orgId === orgId);
  return getPlan(state.plans, sub && subscriptionGrantsAccess(sub.status) ? sub.planId : "free");
}

/** Whether an employer can receive another application this month. Applicants are never charged. */
export function orgAcceptingApplications(orgId: string): EntitlementCheck {
  if (dataMode() !== "demo") {
    // Monthly application counters still live on demo usage rows — do not invent a deny.
    return { allowed: true };
  }
  const state = db();
  const count = state.applications.filter((a) => a.orgId === orgId && Date.parse(a.appliedAt) >= monthStart()).length;
  return checkLimit(orgPlan(orgId), "applicationsPerMonth", count);
}

/** Whether a job can be applied to right now, with a candidate-facing reason when not. */
export function jobOpenForApplications(job: Job): { open: true } | { open: false; reason: string } {
  if (job.status !== "open") return { open: false, reason: "This job is no longer accepting applications." };
  if (job.deadline && Date.parse(job.deadline) + 86_400_000 < Date.now()) return { open: false, reason: "The application deadline for this job has passed." };
  if (!orgAcceptingApplications(job.orgId).allowed) return { open: false, reason: `This employer isn't accepting new applications through ${brand.name} right now. Please check back later.` };
  return { open: true };
}

export interface SubmitResult {
  application: Application;
  match: MatchResult;
  clarifications: ClarificationRequest[];
}

/**
 * Creates an application, evaluates it, and lets the Autopilot ask for any
 * missing essential details. Nothing here rejects a candidate: applications
 * that don't meet essentials stay in screening for a person to review.
 *
 * Persistence goes through getHiringRepo() (demo + supabase; no cross-mode fallback).
 */
export async function submitApplication(args: {
  job: Job;
  candidate: Candidate;
  facts: Facts;
  answers: Record<string, AnswerValue>;
  source: ApplicationSource;
  documents?: ApplicationDocument[];
  /** Live: the server's own access. Applications are written by the server (applicants can't insert them directly). */
  repo?: ReturnType<typeof getHiringRepo>;
}): Promise<SubmitResult> {
  const { job, candidate } = args;
  const repo = args.repo ?? getHiringRepo();
  const open = jobOpenForApplications(job);
  if (!open.open) throw new ApplicationError(open.reason);

  const email = candidate.email.toLowerCase();
  const existingForJob = await repo.listApplications(job.orgId, { jobId: job.id });
  const duplicate = existingForJob.some((a) => a.candidateId === candidate.id);
  if (duplicate) throw new ApplicationError("An application with this email address has already been submitted for this job.");

  // Email-level duplicate (same person, different candidate id) — demo + supabase when email lookup works.
  if (dataMode() === "demo") {
    const state = db();
    const emailDup = state.applications.some((a) => {
      if (a.jobId !== job.id || a.candidateId === candidate.id) return false;
      return state.candidates.find((c) => c.id === a.candidateId)?.email.toLowerCase() === email;
    });
    if (emailDup) throw new ApplicationError("An application with this email address has already been submitted for this job.");
  } else if (await repo.hasApplicationForEmail(job.id, email)) {
    throw new ApplicationError("An application with this email address has already been submitted for this job.");
  }

  const now = new Date().toISOString();
  const app: Application = {
    id: newId("app"),
    orgId: job.orgId,
    jobId: job.id,
    candidateId: candidate.id,
    source: args.source,
    stage: "applied",
    stageHistory: [{ from: null, to: "applied", at: now, by: "system" }],
    facts: args.facts,
    answers: args.answers,
    documents: args.documents ?? [],
    notes: [],
    markedForReview: false,
    appliedAt: now,
    updatedAt: now,
  };

  const inserted = await repo.insertApplication(app);
  if (!inserted.created) {
    throw new ApplicationError("An application with this email address has already been submitted for this job.");
  }
  let working = inserted.application;

  if (dataMode() === "demo") {
    db().usage.push({ id: newId("use"), orgId: job.orgId, kind: "application_processed", quantity: 1, at: now });
  }

  const match = upsertMatch(job, working);
  moveStage(working, "screening", "system", "Automatically screened");
  if (match.essential === "meets") moveStage(working, "ready_for_review", "system", "Meets essential requirements");
  working = await repo.upsertApplication(working);

  await recordAuditEvent({
    orgId: job.orgId,
    actorId: candidate.userId ?? "system",
    action: "application.submitted",
    targetType: "application",
    targetId: working.id,
    detail: `${job.title} via ${args.source}`,
    idempotencyKey: `audit:application.submitted:${working.id}`,
  });
  await emitOrgMemberNotifications({
    orgId: job.orgId,
    exceptUserId: candidate.userId,
    entry: {
      kind: "status_change",
      section: "hiring",
      title: `New application: ${candidate.fullName}`,
      body: `${job.title} · ${match.essential === "meets" ? "Meets essentials" : match.essential === "insufficient_info" ? "Needs more info" : "In screening"}`,
      href: `/employer/candidates/${working.id}`,
      actionRequired: match.essential === "meets",
      idempotencyKey: `application.submitted:${working.id}`,
    },
  });
  if (dataMode() === "demo") commit();

  let clarifications: ClarificationRequest[] = [];
  const orgSettings =
    dataMode() === "demo"
      ? db().organisations.find((o) => o.id === job.orgId)?.settings
      : undefined;
  // Autopilot clarifications: demo uses org settings + plan; supabase skips until org settings are on repo.
  const autopilot =
    dataMode() === "demo" &&
    orgSettings?.clarificationAutopilot &&
    hasFeature(orgPlan(job.orgId), "clarification_autopilot").allowed &&
    match.essential === "insufficient_info";
  if (autopilot && orgSettings) {
    const essentialMissing = match.criteria.filter((c) => c.kind === "essential").flatMap((c) => c.missing);
    try {
      clarifications = await requestClarifications({
        job,
        app: working,
        items: essentialMissing,
        createdBy: "autopilot",
        dueDays: orgSettings.clarificationResponseDays,
      });
    } catch (err) {
      if (!(err instanceof ClarificationError)) throw err;
      working.stageHistory.push({
        from: working.stage,
        to: working.stage,
        at: new Date().toISOString(),
        by: "system",
        note: `Autopilot didn't ask: ${err.message}`,
      });
      working = await repo.upsertApplication(working);
      if (dataMode() === "demo") commit();
    }
  }
  return { application: working, match, clarifications };
}
