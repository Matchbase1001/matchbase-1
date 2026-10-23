import "server-only";
import { brand } from "@/config/brand";
import { checkLimit, getPlan, hasFeature, subscriptionGrantsAccess, type EntitlementCheck } from "@/lib/billing/plans";
import type { AnswerValue, Application, ApplicationDocument, ApplicationSource, Candidate, ClarificationRequest, Facts, Job, MatchResult } from "@/lib/domain/types";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { audit, notifyOrgMembers } from "./audit";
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
 */
export function submitApplication(args: {
  job: Job;
  candidate: Candidate;
  facts: Facts;
  answers: Record<string, AnswerValue>;
  source: ApplicationSource;
  documents?: ApplicationDocument[];
}): SubmitResult {
  const { job, candidate } = args;
  const state = db();
  const open = jobOpenForApplications(job);
  if (!open.open) throw new ApplicationError(open.reason);
  const email = candidate.email.toLowerCase();
  const duplicate = state.applications.some((a) => {
    if (a.jobId !== job.id) return false;
    if (a.candidateId === candidate.id) return true;
    return state.candidates.find((c) => c.id === a.candidateId)?.email.toLowerCase() === email;
  });
  if (duplicate) throw new ApplicationError("An application with this email address has already been submitted for this job.");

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
  state.applications.push(app);
  state.usage.push({ id: newId("use"), orgId: job.orgId, kind: "application_processed", quantity: 1, at: now });

  const match = upsertMatch(job, app);
  moveStage(app, "screening", "system", "Automatically screened");
  if (match.essential === "meets") moveStage(app, "ready_for_review", "system", "Meets essential requirements");
  audit({ orgId: job.orgId, actorId: candidate.userId ?? "system", action: "application.submitted", targetType: "application", targetId: app.id, detail: `${job.title} via ${args.source}` });
  notifyOrgMembers(
    job.orgId,
    {
      kind: "status_change",
      section: "hiring",
      title: `New application: ${candidate.fullName}`,
      body: `${job.title} · ${match.essential === "meets" ? "Meets essentials" : match.essential === "insufficient_info" ? "Needs more info" : "In screening"}`,
      href: `/employer/candidates/${app.id}`,
      actionRequired: match.essential === "meets",
    },
    { exceptUserId: candidate.userId },
  );
  commit();

  let clarifications: ClarificationRequest[] = [];
  const org = state.organisations.find((o) => o.id === job.orgId);
  if (match.essential === "insufficient_info" && org?.settings.clarificationAutopilot && hasFeature(orgPlan(job.orgId), "clarification_autopilot").allowed) {
    const essentialMissing = match.criteria.filter((c) => c.kind === "essential").flatMap((c) => c.missing);
    try {
      clarifications = requestClarifications({ job, app, items: essentialMissing, createdBy: "autopilot", dueDays: org.settings.clarificationResponseDays });
    } catch (err) {
      if (!(err instanceof ClarificationError)) throw err;
      app.stageHistory.push({ from: app.stage, to: app.stage, at: new Date().toISOString(), by: "system", note: `Autopilot didn't ask: ${err.message}` });
      commit();
    }
  }
  return { application: app, match, clarifications };
}
