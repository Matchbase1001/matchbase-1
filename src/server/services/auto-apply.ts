import "server-only";
import type { AutoApplyPolicy, AutoApplyQueueItem } from "@/lib/domain/workforce";
import type { Candidate, Job } from "@/lib/domain/types";
import type { DemoState } from "@/server/demo/state";
import { validateAnswers } from "@/lib/forms/questions";
import { jobFit } from "@/server/queries/candidate";

export interface AutoApplyEvaluation {
  decision: AutoApplyQueueItem["decision"];
  fitScore: number | null;
  reasons: string[];
}

/**
 * Durable submission usage, counted from the applications actually sent by
 * the assistant — never from in-memory counters, so caps survive queue
 * refreshes, retries and concurrent runs. Day/week boundaries use UTC dates
 * (stated in the policy copy).
 */
export function autoApplyUsage(state: DemoState, candidateId: string, nowIso: string): { today: number; week: number } {
  const today = nowIso.slice(0, 10);
  const d = new Date(`${today}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // Monday
  const weekStart = d.toISOString().slice(0, 10);
  let t = 0, w = 0;
  for (const a of state.applications) {
    if (a.candidateId !== candidateId || a.source !== "auto_apply_policy") continue;
    const day = a.appliedAt.slice(0, 10);
    if (day === today) t++;
    if (day >= weekStart && day <= today) w++;
  }
  return { today: t, week: w };
}

export function autoApplyCapCheck(state: DemoState, policy: AutoApplyPolicy, candidateId: string, nowIso: string): { ok: true } | { ok: false; reason: string } {
  const usage = autoApplyUsage(state, candidateId, nowIso);
  if (usage.today >= policy.dailyCap) return { ok: false, reason: `Your daily assistant cap (${policy.dailyCap}/day) is reached. You can still apply yourself from the job page.` };
  if (usage.week >= policy.weeklyCap) return { ok: false, reason: `Your weekly assistant cap (${policy.weeklyCap}/week) is reached. You can still apply yourself from the job page.` };
  return { ok: true };
}

/**
 * Pure gate evaluation for the application assistant. The threshold is a fit
 * INDEX (canonical integer score), never a hiring probability. Every unknown
 * or unanswerable mandatory condition routes to human review — answers and
 * legal declarations are never fabricated.
 */
export function evaluateAutoApply(state: DemoState, candidate: Candidate, policy: AutoApplyPolicy, job: Job): AutoApplyEvaluation {
  const reasons: string[] = [];
  if (job.status !== "open" || !job.marketplaceVisible) return { decision: "skipped", fitScore: null, reasons: ["Job is not open on Matchbase."] };
  if (policy.blockedOrgIds.includes(job.orgId)) return { decision: "skipped", fitScore: null, reasons: ["Employer is on your blocked list."] };
  const existing = state.applications.find((a) => a.candidateId === candidate.id && a.jobId === job.id);
  if (existing) {
    const withdrawn = existing.stage === "closed" && existing.stageHistory.some((h) => h.to === "closed" && /withdrawn/i.test(h.note ?? ""));
    return { decision: "skipped", fitScore: null, reasons: [withdrawn ? "You previously withdrew from this job — it will not be resubmitted automatically." : "You have already applied to this job."] };
  }
  if (policy.roleKeywords.length) {
    const hay = `${job.title} ${job.department}`.toLowerCase();
    if (!policy.roleKeywords.some((k) => hay.includes(k.toLowerCase()))) return { decision: "skipped", fitScore: null, reasons: ["Role does not match your saved role keywords."] };
  }
  if (policy.employmentTypes.length && !job.employmentTypes.some((t) => policy.employmentTypes.includes(t))) return { decision: "skipped", fitScore: null, reasons: ["Employment type does not match your policy."] };
  if (policy.suburbs.length) {
    const loc = `${job.location.label} ${job.location.city}`.toLowerCase();
    if (!policy.suburbs.some((s) => loc.includes(s.toLowerCase()))) return { decision: "skipped", fitScore: null, reasons: ["Location does not match your saved suburbs."] };
  }

  const fit = jobFit(candidate, job);
  const score = fit.employerSide.preferenceScore;
  if (score === null || score < policy.threshold) {
    return { decision: "skipped", fitScore: score, reasons: [`Fit index ${score ?? "unknown"} is below your threshold of ${policy.threshold}.`] };
  }

  if (fit.employerSide.essential !== "meets") {
    const missing = fit.employerSide.criteria.filter((c) => c.kind === "essential" && c.status !== "met").map((c) => c.label);
    reasons.push(`Essential requirements are not confirmed as met${missing.length ? `: ${missing.slice(0, 3).join(", ")}` : ""}. Unknown information is never guessed — please review.`);
  }
  const unanswered = validateAnswers(job.questions, {});
  if (!unanswered.ok) reasons.push("This job asks questions your saved profile cannot answer. Nothing was answered or declared for you — please review.");
  if (policy.minHourlyCents !== undefined) {
    if (!job.salary) reasons.push("Pay is not listed for this job, so your minimum pay cannot be checked.");
    else if (job.salary.period !== "hour") reasons.push("Pay is not advertised hourly, so your minimum pay cannot be verified automatically.");
    else if (Math.round(job.salary.min * 100) < policy.minHourlyCents) reasons.push("Advertised pay is below your saved minimum.");
  }
  const hardMisalign = fit.candidateSide.dimensions.filter((d) => d.status === "misaligned" && (d.key === "location" || d.key === "arrangement" || d.key === "employment_type" || d.key === "salary"));
  if (hardMisalign.length) reasons.push(`This job conflicts with your saved preferences (${hardMisalign.map((d) => d.label).join(", ")}).`);

  if (reasons.length) return { decision: "needs_review", fitScore: score, reasons };
  return { decision: "queued", fitScore: score, reasons: ["All mandatory checks pass and the fit index meets your threshold."] };
}
