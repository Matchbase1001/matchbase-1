import "server-only";
import type { Application, ClarificationRequest, EssentialOutcome, Job, MissingInfo, PipelineStage } from "@/lib/domain/types";
import { applyClarificationAnswer, selectQuestionsToAsk, validateAnswer, type AnswerInput } from "@/lib/matching/clarification";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { audit, notify } from "./audit";
import { getJobMatches, matchApplication } from "./matching";

export class ClarificationError extends Error {}

/** Candidate-controlled limits on how often they can be asked questions. */
function remainingWeeklyAllowance(candidateId: string): number {
  const state = db();
  const cand = state.candidates.find((c) => c.id === candidateId);
  if (!cand) return 0;
  const consent = [...cand.consents].reverse().find((c) => c.type === "clarification_messages");
  if (consent && !consent.granted) return 0;
  if (!cand.notificationPrefs.clarificationRequests) return 0;
  const weekAgo = Date.now() - 7 * 86_400_000;
  const recent = state.clarifications.filter((c) => c.candidateId === candidateId && Date.parse(c.createdAt) >= weekAgo).length;
  return Math.max(0, cand.notificationPrefs.maxClarificationsPerWeek - recent);
}

export function clarificationAllowance(candidateId: string) {
  return remainingWeeklyAllowance(candidateId);
}

/**
 * Creates targeted clarification requests for missing information.
 * Never repeats a question that is already pending or answered for this application.
 */
export function requestClarifications(args: { job: Job; app: Application; items: MissingInfo[]; createdBy: string | "autopilot"; dueDays: number }): ClarificationRequest[] {
  const state = db();
  const prior = state.clarifications.filter((c) => c.applicationId === args.app.id && (c.status === "pending" || c.status === "answered"));
  const allowance = remainingWeeklyAllowance(args.app.candidateId);
  if (allowance === 0) throw new ClarificationError("This candidate has reached their limit for clarification questions this week, or has opted out of them.");
  const toAsk = selectQuestionsToAsk(args.items, prior, allowance);
  if (toAsk.length === 0) throw new ClarificationError("These questions have already been asked.");

  const now = new Date();
  const created = toAsk.map<ClarificationRequest>((m) => ({
    id: newId("clr"),
    orgId: args.job.orgId,
    jobId: args.job.id,
    applicationId: args.app.id,
    candidateId: args.app.candidateId,
    requirementId: m.requirementId,
    attribute: m.attribute,
    question: m.question,
    reason: m.reason,
    answerType: m.answerType,
    options: m.options,
    slot: m.slot,
    status: "pending",
    createdBy: args.createdBy,
    createdAt: now.toISOString(),
    dueAt: new Date(now.getTime() + args.dueDays * 86_400_000).toISOString(),
    remindersSent: 0,
  }));
  state.clarifications.push(...created);

  if (["applied", "screening", "ready_for_review"].includes(args.app.stage)) {
    moveStage(args.app, "clarification", args.createdBy === "autopilot" ? "system" : args.createdBy, "Clarification requested");
  }
  const cand = state.candidates.find((c) => c.id === args.app.candidateId);
  if (cand?.userId) {
    const org = state.organisations.find((o) => o.id === args.job.orgId);
    notify({
      userId: cand.userId,
      kind: "clarification_request",
      title: `${org?.name ?? "An employer"} has a quick question`,
      body: created.length === 1 ? created[0].question : `${created.length} questions about your application for ${args.job.title}.`,
      href: "/candidate/messages",
    });
  }
  audit({
    orgId: args.job.orgId,
    actorId: args.createdBy === "autopilot" ? "system" : args.createdBy,
    action: "clarification.requested",
    targetType: "application",
    targetId: args.app.id,
    detail: created.map((c) => c.question).join(" | "),
  });
  incrementUsage(args.job.orgId, "clarification_sent", created.length);
  commit([args.job.id]);
  return created;
}

function incrementUsage(orgId: string, kind: "clarification_sent", quantity: number) {
  db().usage.push({ id: newId("use"), orgId, kind, quantity, at: new Date().toISOString() });
}

export function moveStage(app: Application, to: PipelineStage, by: string, note?: string) {
  if (app.stage === to) return;
  app.stageHistory.push({ from: app.stage, to, at: new Date().toISOString(), by, note });
  app.stage = to;
  app.updatedAt = new Date().toISOString();
}

export interface AnswerOutcome {
  before: EssentialOutcome;
  after: EssentialOutcome;
  scoreBefore: number | null;
  scoreAfter: number | null;
}

/**
 * Applies a candidate's answer to the application facts, recalculates the
 * match, advances the pipeline where appropriate and notifies the recruiter.
 */
export function answerClarification(args: { clarificationId: string; candidateId: string; value: AnswerInput }): AnswerOutcome {
  const state = db();
  const clar = state.clarifications.find((c) => c.id === args.clarificationId && c.candidateId === args.candidateId);
  if (!clar) throw new ClarificationError("This question could not be found.");
  if (clar.status !== "pending") throw new ClarificationError("This question has already been answered or is no longer active.");
  const validated = validateAnswer(clar.answerType, args.value, clar.options);
  if (!validated.ok) throw new ClarificationError(validated.error);

  const app = state.applications.find((a) => a.id === clar.applicationId);
  const job = state.jobs.find((j) => j.id === clar.jobId);
  if (!app || !job) throw new ClarificationError("The related application is no longer available.");

  const before = matchApplication(job, app);
  const requirement = job.requirements.find((r) => r.id === clar.requirementId);
  const now = new Date();
  app.facts = applyClarificationAnswer(app.facts, clar, requirement, validated.value, now);
  app.updatedAt = now.toISOString();
  const after = matchApplication(job, app);

  clar.status = "answered";
  clar.response = { value: validated.value, answeredAt: now.toISOString() };
  clar.outcomeChange = { before: before.essential, after: after.essential };

  const stillPending = state.clarifications.some((c) => c.applicationId === app.id && c.status === "pending");
  if (!stillPending && app.stage === "clarification") {
    moveStage(app, after.essential === "meets" ? "ready_for_review" : "screening", "system", "Clarification answered; match recalculated");
  }

  const cand = state.candidates.find((c) => c.id === clar.candidateId);
  const recipients = new Set<string>();
  if (typeof clar.createdBy === "string" && clar.createdBy !== "autopilot") recipients.add(clar.createdBy);
  if (app.assignedRecruiterId) recipients.add(app.assignedRecruiterId);
  if (recipients.size === 0) {
    for (const m of state.members) if (m.orgId === job.orgId && (m.role === "owner" || m.role === "recruiter")) recipients.add(m.userId);
  }
  for (const userId of recipients) {
    notify({
      userId,
      kind: "clarification_answered",
      section: "hiring",
      title: `${cand?.fullName ?? "A candidate"} answered a clarification`,
      body: before.essential === after.essential ? `“${clar.question}” — match updated.` : `Essential outcome changed from ${label(before.essential)} to ${label(after.essential)}.`,
      href: `/employer/candidates/${app.id}`,
      actionRequired: before.essential !== after.essential,
    });
  }
  audit({
    orgId: job.orgId,
    actorId: cand?.userId ?? "system",
    action: "clarification.answered",
    targetType: "application",
    targetId: app.id,
    detail: `${clar.question} → ${String(validated.value)}`,
  });
  commit([job.id]);
  getJobMatches(job, "clarification_answered");
  return { before: before.essential, after: after.essential, scoreBefore: before.preferenceScore, scoreAfter: after.preferenceScore };
}

export function declineClarification(args: { clarificationId: string; candidateId: string }) {
  const state = db();
  const clar = state.clarifications.find((c) => c.id === args.clarificationId && c.candidateId === args.candidateId);
  if (!clar || clar.status !== "pending") throw new ClarificationError("This question is no longer active.");
  clar.status = "declined";
  const app = state.applications.find((a) => a.id === clar.applicationId);
  if (app && app.stage === "clarification" && !state.clarifications.some((c) => c.applicationId === app.id && c.status === "pending")) {
    moveStage(app, "screening", "system", "Candidate preferred not to answer");
  }
  commit([clar.jobId]);
}

function label(o: EssentialOutcome) {
  return { meets: "meets essentials", does_not_meet: "essential not met", insufficient_info: "missing information", needs_review: "needs review" }[o];
}
