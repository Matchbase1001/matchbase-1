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
import { getPublicJobById, loadCandidateApplicationRows } from "@/server/queries/hiring-data";
import { premiumText } from "@/server/premium/ai";
import { openPremiumPortal, premiumCheckoutReady, schedulePremiumCancellation, startPremiumCheckout } from "@/server/premium/checkout";
import { hasPremium, requireAi, requirePremium, requirePremiumOpen } from "@/server/premium/access";
import { australiaDay, FREE_INTERVIEW_PRACTICES_PER_DAY, remainingFreePractices } from "@/lib/premium/interview-quota";
import { readCandidateResumeText } from "@/server/premium/resume-file";
import { renderTextPdf } from "@/server/premium/pdf";
import {
  careerGoalFor,
  listAlerts,
  listLetters,
  interviewUsageForDay,
  listMatchNotes,
  listResumeCritiques,
  listResumes,
  listSearches,
  listSignals,
  resumeById,
  saveAlert,
  saveCareerGoal,
  saveInterview,
  saveLetter,
  saveInterviewUsage,
  saveMatchNote,
  saveResumeCritique,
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
  revalidatePath("/candidate/interview");
}

export async function setDemoPremium(enabled: boolean) {
  return run(async () => {
    await requirePremiumOpen();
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
    await requirePremiumOpen();
    const { user, candidate } = await requireCandidate();
    if (!premiumCheckoutReady(interval)) throw new UserFacingError("Stripe is not configured for Matchbase Premium, so a card cannot be charged.");
    const url = await startPremiumCheckout({ userId: user.id, candidateId: candidate.id, email: user.email, interval });
    return { url };
  });
}

export async function openPremiumBillingPortal() {
  return run(async () => {
    await requirePremiumOpen();
    const { user } = await requireCandidate();
    return { url: await openPremiumPortal(user.id) };
  });
}

export async function setPremiumCancellation(cancel: boolean) {
  return run(async () => {
    await requirePremiumOpen();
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

export async function generateCoverLetter(input: { jobId?: string; tone: CoverTone; feedback?: "too_long" | "too_robotic" | "too_short"; currentBody?: string; regenerate?: boolean }) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    if (!input.jobId) throw new UserFacingError("Choose the job this cover letter is for.");
    const resume = await readCandidateResumeText(candidate);
    if (!resume) throw new UserFacingError("Upload a resume on your profile before generating a cover letter.");
    if (!resume.text) throw new UserFacingError("The uploaded resume could not be read. Upload a PDF or DOCX with selectable text.");
    const job = await findJob(input.jobId);
    const feedbackTask =
      input.feedback === "too_long"
        ? "The candidate said the previous letter is too long. Write a shorter version."
        : input.feedback === "too_short"
          ? "The candidate said the previous letter is too short. Write a fuller version that still stays concise."
          : input.feedback === "too_robotic"
            ? "The candidate said the previous letter sounds too robotic. Rewrite it in a more natural human voice."
            : input.regenerate
              ? "Write a new cover letter from scratch."
              : "Write a cover letter.";
    const body = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "cover-letter",
      task: `${feedbackTask} Use the uploaded resume and the job description. Do not invent experience. Return the letter only.`,
      facts: {
        resumeFileName: resume.fileName,
        resumeText: resume.text,
        previousLetter: input.currentBody?.slice(0, 8000) ?? null,
        job: jobFacts(job),
        profile: letterFacts(candidate, job, relevantExperience(candidate, `${job.title} ${job.description}`)),
      },
    });
    const now = new Date().toISOString();
    const id = newId("plet");
    await saveLetter({
      id,
      candidateId: candidate.id,
      userId: user.id,
      name: `${job.title} letter`,
      jobId: job.id,
      tone: input.tone,
      body,
      createdAt: now,
      updatedAt: now,
    });
    refresh();
    return { id, body };
  });
}

export async function critiqueUploadedResume(jobId: string) {
  return run(async () => {
    const { user, candidate } = await requireCandidate();
    await requirePremium(user.id);
    if (!jobId) throw new UserFacingError("Choose the job this critique is for.");
    const resume = await readCandidateResumeText(candidate);
    if (!resume) throw new UserFacingError("Upload a resume on your profile before using Resume Builder.");
    if (!resume.text) throw new UserFacingError("The uploaded resume could not be read. Upload a PDF or DOCX with selectable text.");
    const job = await findJob(jobId);
    const body = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "resume-critique",
      task: "Critique this uploaded resume against the job. Cover relevance to the job description and position, missing skills or experience the job asks for, weak or vague sections, and what to strengthen. Use only the resume and the job. Do not invent employers, dates, qualifications, or results. Do not promise a job or an ATS score. Do not rewrite the resume. Return practical advice the candidate can use when editing the file themselves.",
      facts: { resumeFileName: resume.fileName, resumeText: resume.text, job: jobFacts(job) },
    });
    await saveResumeCritique({
      id: newId("pcrit"),
      candidateId: candidate.id,
      userId: user.id,
      jobId: job.id,
      resumeFileName: resume.fileName,
      body,
      createdAt: new Date().toISOString(),
    });
    refresh();
    return { body };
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

export async function interviewQuotaStatus() {
  const { user, candidate } = await requireCandidate();
  const day = australiaDay();
  const used = (await interviewUsageForDay(candidate.id, day))?.count ?? 0;
  const premium = await hasPremium(user.id);
  return {
    used,
    remaining: remainingFreePractices(used),
    premium,
    limit: FREE_INTERVIEW_PRACTICES_PER_DAY,
  };
}

export async function startInterview(jobId: string | null) {
  return run(async () => {
    await requirePremiumOpen();
    const { user, candidate } = await requireCandidate();
    if (!jobId) throw new UserFacingError("Choose a job you have applied to.");
    requireAi();
    const applied = (await loadCandidateApplicationRows(candidate)).some((row) => row.jobId === jobId);
    if (!applied) throw new UserFacingError("Interview practice is available after you apply to that job.");
    const premium = await hasPremium(user.id);
    const day = australiaDay();
    const usage = await interviewUsageForDay(candidate.id, day);
    const used = usage?.count ?? 0;
    if (!premium && used >= FREE_INTERVIEW_PRACTICES_PER_DAY) {
      throw new UserFacingError("You have used today's 3 free interview practices. Join Matchbase Premium to continue.");
    }
    const job = await findJob(jobId);
    const resume = await readCandidateResumeText(candidate);
    const raw = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "interview",
      task: "Write exactly 5 interview questions for this job, one per line, numbered 1 to 5. Use a natural interviewer voice. Base them on the job title, description, and requirements. Do not invent candidate experience.",
      facts: {
        job: jobFacts(job),
        profile: { skills: candidate.skills, experience: candidate.experience.map((role) => ({ title: role.title, employer: role.employer })) },
        resumeText: resume?.text ?? null,
      },
    });
    const questions = parseInterviewQuestions(raw);
    if (questions.length < 5) throw new UserFacingError("The interview questions could not be prepared. Please try again.");
    const now = new Date().toISOString();
    const id = newId("pint");
    await saveInterview({
      id,
      candidateId: candidate.id,
      userId: user.id,
      jobId: job.id,
      title: job.title,
      questions,
      status: "active",
      turns: [{ id: newId("turn"), role: "interviewer", text: questions[0]!, at: now }],
      createdAt: now,
      updatedAt: now,
    });
    await saveInterviewUsage({
      id: usage?.id ?? newId("puse"),
      candidateId: candidate.id,
      userId: user.id,
      day,
      count: used + 1,
      updatedAt: now,
    });
    refresh();
    return { id };
  });
}

export async function helpInterviewAnswer(sessionId: string) {
  return run(async () => {
    await requirePremiumOpen();
    const { user, candidate } = await requireCandidate();
    const session = (await listInterviews(candidate.id)).find((row) => row.id === sessionId);
    if (!session || session.userId !== user.id) throw new UserFacingError("That practice session was not found.");
    await assertInterviewSessionAccess(user.id, candidate.id, session.createdAt);
    const job = session.jobId ? await findJob(session.jobId) : undefined;
    const resume = await readCandidateResumeText(candidate);
    const question = [...session.turns].reverse().find((turn) => turn.role === "interviewer")?.text;
    const help = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "interview",
      task: "Give a short hint for answering this interview question. Suggest a structure and an angle based only on the candidate's real background. Do not invent experience. Do not write a full script they can paste.",
      facts: {
        question,
        job: job ? jobFacts(job) : null,
        skills: candidate.skills,
        experience: candidate.experience.map((role) => ({ title: role.title, employer: role.employer, responsibilities: role.responsibilities })),
        resumeText: resume?.text ?? null,
      },
    });
    return { help };
  });
}

export async function answerInterview(sessionId: string, answer: string) {
  return run(async () => {
    await requirePremiumOpen();
    const { user, candidate } = await requireCandidate();
    const session = (await listInterviews(candidate.id)).find((row) => row.id === sessionId);
    if (!session || session.userId !== user.id) throw new UserFacingError("That practice session was not found.");
    await assertInterviewSessionAccess(user.id, candidate.id, session.createdAt);
    if (session.status === "complete") throw new UserFacingError("This practice is already finished.");
    const now = new Date().toISOString();
    const job = session.jobId ? await findJob(session.jobId) : undefined;
    const questions = session.questions?.length ? session.questions : interviewQuestions(candidate, job);
    const asked = session.turns.filter((turn) => turn.role === "interviewer").length;
    const feedback = await premiumText({
      candidateId: candidate.id,
      userId: user.id,
      feature: "interview",
      task: "Give natural interviewer feedback on this answer. Comment on relevance to the job, structure, and one way to make it clearer. Do not judge personality. Do not predict an interview result. Four short sentences.",
      facts: { question: session.turns.at(-1)?.text, answer: answer.slice(0, 2000), job: job ? jobFacts(job) : null },
    });
    session.turns.push({ id: newId("turn"), role: "candidate", text: answer.slice(0, 2000), at: now, feedback });
    if (asked >= questions.length) {
      const wrap = await premiumText({
        candidateId: candidate.id,
        userId: user.id,
        feature: "interview",
        task: "Write a short wrap-up of this practice interview. Mention what went well and what to practise next. Do not predict whether they will get the job.",
        facts: { jobTitle: job?.title ?? session.title, turns: session.turns.map((turn) => ({ role: turn.role, text: turn.text, feedback: turn.feedback ?? null })) },
      });
      session.turns.push({ id: newId("turn"), role: "interviewer", text: wrap, at: now });
      session.status = "complete";
    } else {
      session.turns.push({ id: newId("turn"), role: "interviewer", text: questions[asked] ?? questions[questions.length - 1]!, at: now });
    }
    session.updatedAt = now;
    await saveInterview(session);
    refresh();
    return { feedback, complete: session.status === "complete" };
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

function jobFacts(job: Job) {
  return {
    title: job.title,
    industry: job.industry,
    description: job.description.slice(0, 2500),
    responsibilities: job.responsibilities,
    requirements: job.requirements.map((requirement) => requirement.label),
  };
}

async function assertInterviewSessionAccess(userId: string, candidateId: string, createdAt: string) {
  if (await hasPremium(userId)) return;
  const day = australiaDay(new Date(createdAt));
  if (day !== australiaDay()) {
    throw new UserFacingError("This free practice is from another day. Join Matchbase Premium to continue interview practice.");
  }
  void candidateId;
}

function parseInterviewQuestions(raw: string): string[] {
  return raw
    .split(/\n+/)
    .map((line) => line.replace(/^\s*\d+[\).\:-]\s*/, "").trim())
    .filter((line) => line.length > 8)
    .slice(0, 5);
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

export async function latestResumeCritique(jobId: string) {
  const { user, candidate } = await requireCandidate();
  await requirePremium(user.id);
  return (await listResumeCritiques(candidate.id)).find((row) => row.jobId === jobId) ?? null;
}

export async function savedSearchNames() {
  const { candidate } = await requireCandidate();
  return listSearches(candidate.id);
}
