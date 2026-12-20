"use server";

import { revalidatePath } from "next/cache";
import { env } from "@/config/env";
import type { Candidate, Job } from "@/lib/domain/types";
import { careerPathways } from "@/lib/premium/career-paths";
import { explainRecommendation, matchesPremiumPrefs } from "@/lib/premium/discover";
import { scorePremiumMatch } from "@/lib/premium/match-score";
import { PREMIUM_PRICES, type PremiumInterval } from "@/lib/premium/pricing";
import { relevantExperience, resumeDraftFromProfile } from "@/lib/premium/resume-draft";
import type { CoverTone, PremiumSearchPrefs, ResumeTemplateId } from "@/lib/premium/types";
import { requireCandidate } from "@/server/auth/session";
import { UserFacingError, run } from "@/server/actions/result";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { browsableJobs } from "@/server/queries/candidate";
import { getPublicJobById } from "@/server/queries/hiring-data";
import { premiumText } from "@/server/premium/ai";
import { openPremiumPortal, premiumCheckoutReady, schedulePremiumCancellation, startPremiumCheckout } from "@/server/premium/checkout";
import { requirePremium } from "@/server/premium/access";
import { renderTextPdf } from "@/server/premium/pdf";
import {
  careerGoalFor,
  listAlerts,
  listLetters,
  listMatchNotes,
  listResumes,
  listSearches,
  listSignals,
  resumeById,
  saveAlert,
  saveCareerGoal,
  saveInterview,
  saveLetter,
  saveMatchNote,
  saveResume,
  saveSearch,
  saveSignal,
  saveSubscription,
  subscriptionForUser,
  listInterviews,
} from "@/server/premium/store";
import { emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";

function refresh() {
  revalidatePath("/candidate/premium");
  revalidatePath("/candidate/jobs");
  revalidatePath("/candidate/settings");
}

export async function setDemoPremium(enabled: boolean) {
  return run(async () => {
    if (env.APP_DATA_MODE !== "demo") throw new UserFacingError("The demo entitlement switch is not available outside demo mode.");
    const { user, candidate } = await requireCandidate();
    const existing = await subscriptionForUser(user.id);
    if (existing?.provider === "stripe") {
      throw new UserFacingError("This account is billed by Stripe. Use billing to cancel. The demo switch will not change a paid subscription.");
    }
    const now = new Date();
    const end = new Date(now);
    end.setDate(end.getDate() + (enabled ? 30 : 0));
    await saveSubscription({
      id: existing?.id ?? newId("csub"),
      userId: user.id,
      candidateId: candidate.id,
      status: enabled ? "active" : "canceled",
      interval: existing?.interval ?? "month",
      provider: "demo",
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: end.toISOString(),
      cancelAtPeriodEnd: false,
      sponsorOrgId: null,
      createdAt: existing?.createdAt ?? now.toISOString(),
      updatedAt: now.toISOString(),
    });
    await recordAuditEvent({
      actorId: user.id,
      action: enabled ? "premium.demo_granted" : "premium.demo_revoked",
      targetType: "candidate_subscription",
      targetId: user.id,
      detail: "Demo entitlement only. No card was charged.",
    });
    refresh();
    return { enabled };
  });
}

export async function beginPremiumCheckout(interval: PremiumInterval) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    if (!premiumCheckoutReady(interval)) throw new UserFacingError("Stripe is not configured for Matchbase Premium, so a card cannot be charged.");
    const url = await startPremiumCheckout({ userId: user.id, candidateId: candidate.id, email: user.email, interval });
    return { url };
  });
}

export async function openPremiumBillingPortal() {
  return run(async () => {
    const { user } = await requireCandidate();
    return { url: await openPremiumPortal(user.id) };
  });
}

export async function setPremiumCancellation(cancel: boolean) {
  return run(async () => {
    const { user } = await requireCandidate();
    await schedulePremiumCancellation(user.id, cancel);
    refresh();
  });
}

export async function createResumeFromProfile(templateId: ResumeTemplateId) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const draft = resumeDraftFromProfile(candidate);
    const now = new Date().toISOString();
    const id = newId("pres");
    await saveResume({
      id,
      candidateId: candidate.id,
      userId: user.id,
      name: "Master resume",
      templateId,
      kind: "master",
      summary: draft.summary,
      sections: draft.sections,
      customised: false,
      sourceProfileUpdatedAt: candidate.profileUpdatedAt,
      createdAt: now,
      updatedAt: now,
    });
    refresh();
    return { id };
  });
}

export async function saveResumeEdits(id: string, input: { name: string; summary: string; sections: { id: string; heading: string; body: string }[]; templateId: ResumeTemplateId }) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const current = await resumeById(id, candidate.id);
    if (!current || current.userId !== user.id) throw new UserFacingError("That resume was not found.");
    await saveResume({
      ...current,
      name: input.name.slice(0, 80),
      summary: input.summary.slice(0, 2000),
      sections: input.sections.map((section) => ({ ...section, body: section.body.slice(0, 6000), heading: section.heading.slice(0, 80) })),
      templateId: input.templateId,
      customised: true,
      updatedAt: new Date().toISOString(),
    });
    refresh();
  });
}

export async function refreshResumeFromProfile(id: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const current = await resumeById(id, candidate.id);
    if (!current) throw new UserFacingError("That resume was not found.");
    if (current.customised) throw new UserFacingError("This resume has been edited. It was not replaced.");
    const draft = resumeDraftFromProfile(candidate);
    await saveResume({ ...current, summary: draft.summary, sections: draft.sections, sourceProfileUpdatedAt: candidate.profileUpdatedAt, updatedAt: new Date().toISOString() });
    refresh();
  });
}

export async function rewriteResumeSummary(id: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const current = await resumeById(id, candidate.id);
    if (!current) throw new UserFacingError("That resume was not found.");
    const summary = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "resume",
      task: "Rewrite the summary in plain professional English using only the supplied profile text. Return the summary only.",
      facts: { summary: current.summary, headline: candidate.headline, roles: candidate.experience.map((role) => role.title) },
    });
    await saveResume({ ...current, summary, customised: true, updatedAt: new Date().toISOString() });
    refresh();
    return { summary };
  });
}

export async function tailorToJob(jobId: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const job = await findJob(jobId);
    const draft = resumeDraftFromProfile(candidate);
    const relevant = relevantExperience(candidate, `${job.title} ${job.description}`);
    const now = new Date().toISOString();
    const resumeId = newId("pres");
    await saveResume({
      id: resumeId,
      candidateId: candidate.id,
      userId: user.id,
      name: `${job.title} resume`,
      templateId: "modern",
      kind: "application",
      jobId,
      summary: draft.summary,
      sections: draft.sections,
      customised: false,
      sourceProfileUpdatedAt: candidate.profileUpdatedAt,
      createdAt: now,
      updatedAt: now,
    });
    let letterBody = "";
    try {
      letterBody = await premiumText({
        candidateId: candidate.id,
        userId: user.id,
        feature: "cover-letter",
        task: "Write a cover letter of at most 220 words. Use only the facts. Mention the job title and employer. Return the letter only.",
        facts: letterFacts(candidate, job, relevant),
      });
    } catch (err) {
      if (!(err instanceof UserFacingError)) throw err;
      letterBody = "";
    }
    const letterId = newId("plet");
    await saveLetter({
      id: letterId,
      candidateId: candidate.id,
      userId: user.id,
      name: `${job.title} letter`,
      jobId,
      tone: "professional",
      body: letterBody,
      createdAt: now,
      updatedAt: now,
    });
    refresh();
    return { resumeId, letterId, relevant, letterSkipped: letterBody.length === 0 };
  });
}

export async function saveCoverLetter(input: { id?: string; name: string; body: string; tone: CoverTone; jobId?: string }) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const now = new Date().toISOString();
    const existing = input.id ? (await listLetters(candidate.id)).find((row) => row.id === input.id) : undefined;
    const id = existing?.id ?? newId("plet");
    await saveLetter({
      id,
      candidateId: candidate.id,
      userId: user.id,
      name: input.name.slice(0, 80) || "Cover letter",
      jobId: input.jobId,
      tone: input.tone,
      body: input.body.slice(0, 8000),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    refresh();
    return { id };
  });
}

export async function generateCoverLetter(input: { jobId?: string; tone: CoverTone }) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const job = input.jobId ? await findJob(input.jobId) : undefined;
    const body = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "cover-letter",
      task: `Write a ${input.tone} cover letter of at most 220 words. Return the letter only.`,
      facts: letterFacts(candidate, job, job ? relevantExperience(candidate, `${job.title} ${job.description}`) : []),
    });
    const now = new Date().toISOString();
    const id = newId("plet");
    await saveLetter({
      id,
      candidateId: candidate.id,
      userId: user.id,
      name: job ? `${job.title} letter` : "Cover letter",
      jobId: job?.id,
      tone: input.tone,
      body,
      createdAt: now,
      updatedAt: now,
    });
    refresh();
    return { id, body };
  });
}

export async function explainMatch(jobId: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const job = await findJob(jobId);
    const score = scorePremiumMatch(candidate, job);
    const notes = await listMatchNotes(candidate.id, jobId);
    const text = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "match",
      task: "Explain the match in four short paragraphs titled Why this matches, Where you stand out, Potential gaps, and How to improve the application. Use the score object as the only evidence. Mention any candidate corrections and do not argue with them. Do not change the percent.",
      facts: { score, corrections: notes.map((note) => note.note) },
    });
    return { text, percent: score.percent };
  });
}

export async function addMatchNote(jobId: string, category: string, note: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    await saveMatchNote({
      id: newId("pmn"),
      candidateId: candidate.id,
      userId: user.id,
      jobId,
      category: category.slice(0, 40),
      note: note.slice(0, 500),
      createdAt: new Date().toISOString(),
    });
    refresh();
  });
}

export async function startInterview(jobId: string | null) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const job = jobId ? await findJob(jobId) : undefined;
    const questions = interviewQuestions(candidate, job);
    const now = new Date().toISOString();
    const id = newId("pint");
    await saveInterview({
      id,
      candidateId: candidate.id,
      userId: user.id,
      jobId: job?.id,
      title: job ? job.title : "Practice interview",
      turns: [{ id: newId("turn"), role: "interviewer", text: questions[0] ?? "Tell me about a piece of work you are proud of, using the situation, what you did, and the result.", at: now }],
      createdAt: now,
      updatedAt: now,
    });
    refresh();
    return { id };
  });
}

export async function answerInterview(sessionId: string, answer: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const session = (await listInterviews(candidate.id)).find((row) => row.id === sessionId);
    if (!session || session.userId !== user.id) throw new UserFacingError("That practice session was not found.");
    const now = new Date().toISOString();
    const job = session.jobId ? await findJob(session.jobId) : undefined;
    let feedback = "";
    try {
      feedback = await premiumText({
        candidateId: candidate.id,
        userId: user.id,
        feature: "interview",
        task: "Comment on relevance, structure, clarity, and a STAR improvement. Do not judge personality. Do not predict an interview result. Four short sentences.",
        facts: { question: session.turns.at(-1)?.text, answer: answer.slice(0, 2000), jobTitle: job?.title ?? null },
      });
    } catch (err) {
      if (!(err instanceof UserFacingError)) throw err;
      feedback = err.message;
    }
    const questions = interviewQuestions(candidate, job);
    const asked = session.turns.filter((turn) => turn.role === "interviewer").length;
    const next = questions[asked] ?? "That is the last prepared question. You can review this session later.";
    session.turns.push({ id: newId("turn"), role: "candidate", text: answer.slice(0, 2000), at: now, feedback });
    session.turns.push({ id: newId("turn"), role: "interviewer", text: next, at: now });
    session.updatedAt = now;
    await saveInterview(session);
    refresh();
    return { feedback, next };
  });
}

export async function saveCareerTarget(targetTitle: string, notes: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const existing = await careerGoalFor(candidate.id);
    await saveCareerGoal({
      id: existing?.id ?? newId("pgoal"),
      candidateId: candidate.id,
      userId: user.id,
      targetTitle: targetTitle.slice(0, 80),
      notes: notes.slice(0, 1000),
      updatedAt: new Date().toISOString(),
    });
    refresh();
    return careerPathways(candidate, targetTitle);
  });
}

export async function savePremiumSearch(name: string, query: PremiumSearchPrefs) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    await saveSearch({ id: newId("psav"), candidateId: candidate.id, userId: user.id, name: name.slice(0, 60) || "Saved search", query, createdAt: new Date().toISOString() });
    refresh();
  });
}

export async function recordJobSignal(jobId: string, kind: "viewed" | "saved" | "dismissed") {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    await saveSignal({ id: newId("psig"), candidateId: candidate.id, jobId, kind, at: new Date().toISOString() });
    refresh();
  });
}

export async function saveJobAlert(input: { id?: string; name: string; frequency: "instant" | "daily" | "weekly"; prefs: PremiumSearchPrefs; paused?: boolean }) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const existing = input.id ? (await listAlerts(candidate.id)).find((row) => row.id === input.id) : undefined;
    const now = new Date().toISOString();
    const row = {
      id: existing?.id ?? newId("palert"),
      candidateId: candidate.id,
      userId: user.id,
      name: input.name.slice(0, 80) || "Job alert",
      paused: input.paused ?? existing?.paused ?? false,
      frequency: input.frequency,
      prefs: input.prefs,
      notifiedJobIds: existing?.notifiedJobIds ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await saveAlert(row);
    await deliverAlertsForCandidate(candidate, user.id);
    refresh();
    return { id: row.id };
  });
}

export async function setAlertPaused(id: string, paused: boolean) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const row = (await listAlerts(candidate.id)).find((item) => item.id === id);
    if (!row) throw new UserFacingError("That alert was not found.");
    await saveAlert({ ...row, paused, updatedAt: new Date().toISOString() });
    refresh();
  });
}

export async function runMyAlerts() {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    const sent = await deliverAlertsForCandidate(candidate, user.id);
    return { sent };
  });
}

async function deliverAlertsForCandidate(candidate: Candidate, userId: string): Promise<number> {
  const alerts = (await listAlerts(candidate.id)).filter((row) => !row.paused);
  const signals = await listSignals(candidate.id);
  const dismissed = new Set(signals.filter((row) => row.kind === "dismissed").map((row) => row.jobId));
  let sent = 0;
  for (const alert of alerts) {
    const jobs = browsableJobs(candidate).filter((job) => matchesPremiumPrefs(job, alert.prefs) && !dismissed.has(job.id) && !alert.notifiedJobIds.includes(job.id));
    const ranked = jobs
      .map((job) => ({ job, score: scorePremiumMatch(candidate, job).percent ?? 0 }))
      .filter((row) => row.score >= 50)
      .sort((a, b) => b.score - a.score)
      .slice(0, alert.frequency === "instant" ? 3 : 8);
    for (const row of ranked) {
      const reason = explainRecommendation(candidate, row.job, signals);
      await emitNotification({
        userId,
        kind: "match_update",
        title: `Job alert: ${row.job.title}`,
        body: `${reason} This is a job opportunity, not a shift.`,
        href: `/candidate/jobs/${row.job.id}`,
        section: "job_search",
        idempotencyKey: `premium-alert:${alert.id}:${row.job.id}`,
      });
      alert.notifiedJobIds.push(row.job.id);
      sent += 1;
    }
    alert.updatedAt = new Date().toISOString();
    await saveAlert(alert);
  }
  return sent;
}

async function findJob(jobId: string): Promise<Job> {
  const job =
    dataMode() === "supabase"
      ? ((await getHiringRepo().getJobById(jobId)) ?? (await getPublicJobById(jobId))?.job)
      : db().jobs.find((item) => item.id === jobId);
  if (!job || job.status === "draft") throw new UserFacingError("That job is not available.");
  return job;
}

function letterFacts(candidate: Candidate, job: Job | undefined, relevant: string[]) {
  return {
    name: candidate.preferredName || candidate.fullName,
    headline: candidate.headline,
    summary: candidate.summary,
    roles: candidate.experience.map((role) => ({ title: role.title, employer: role.employer, responsibilities: role.responsibilities })),
    skills: candidate.skills,
    relevantExperience: relevant,
    job: job ? { title: job.title, industry: job.industry, description: job.description.slice(0, 1500) } : null,
    priceShownToUser: null,
  };
}

function interviewQuestions(candidate: Candidate, job: Job | undefined): string[] {
  if (!job) {
    return [
      "Tell me about a piece of work on your profile that you are proud of. Use the situation, what you did, and the result.",
      "Which skill on your profile do you use most, and where did you use it?",
    ];
  }
  const fromRequirements = job.requirements.slice(0, 4).map((requirement) => `The role lists “${requirement.label}”. Where in your experience have you done that?`);
  return [
    `Why does ${job.title} fit the work already on your profile?`,
    ...fromRequirements,
    "What would you want the interviewer to know that is easy to miss on a resume?",
  ];
}

export async function premiumPriceSummary() {
  return { month: PREMIUM_PRICES.month, year: PREMIUM_PRICES.year };
}

export async function savedResumeCount() {
  const { candidate } = await requireCandidate();
  return (await listResumes(candidate.id)).length;
}

export async function savedSearchNames() {
  const { candidate } = await requireCandidate();
  return listSearches(candidate.id);
}
