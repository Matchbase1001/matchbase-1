import "server-only";
import type { Application, Candidate, Job, MatchResult, PayPeriod, StaffingPlan } from "@/lib/domain/types";
import { generateAlternatives, shiftAvailabilityCounts, type WorkforceCandidate, type WorkforcePlanResult } from "@/lib/workforce/optimise";
import { emptyAvailability } from "@/lib/domain/time";
import { db } from "@/server/demo/store";
import { getJobMatches } from "./matching";

export type PoolMode = "shortlisted" | "meets" | "viable";

export const POOL_LABELS: Record<PoolMode, { label: string; hint: string }> = {
  shortlisted: { label: "Shortlisted and later", hint: "Shortlisted, interviewing or at offer stage." },
  meets: { label: "Meet essentials", hint: "Every active applicant who meets all essential requirements." },
  viable: { label: "Include missing information", hint: "Also includes applicants whose essentials aren't confirmed yet. They're flagged in results." },
};

const HOURS_PER_WEEK = 38;

function toHourly(amount: number, period: PayPeriod): number {
  switch (period) {
    case "hour":
      return amount;
    case "week":
      return amount / HOURS_PER_WEEK;
    case "month":
      return (amount * 12) / 52 / HOURS_PER_WEEK;
    case "year":
      return amount / 52 / HOURS_PER_WEEK;
  }
}

export interface PoolMember {
  id: string;
  applicationId: string;
  name: string;
  hourlyRate: number;
  rateSource: "expectation" | "plan_default";
  essential: MatchResult["essential"];
  stage: Application["stage"];
  maxWeeklyHours: number;
}

function toWorkforceCandidate(plan: StaffingPlan, app: Application, cand: Candidate | undefined, match: MatchResult | undefined): { wc: WorkforceCandidate; member: PoolMember } {
  const av = app.facts.availability?.value.kind === "availability" ? app.facts.availability.value.value : emptyAvailability();
  const pay = app.facts.salary_expectation?.value.kind === "money" ? app.facts.salary_expectation.value.value : undefined;
  const fromExpectation = pay && pay.currency === plan.currency ? Math.round(toHourly(pay.amount, pay.period) * 100) / 100 : undefined;
  const desiredHours = app.facts.weekly_hours?.value.kind === "number" ? app.facts.weekly_hours.value.value : undefined;
  const maxWeeklyHours = Math.min(plan.maxHoursPerWeek, av.maxWeeklyHours ?? desiredHours ?? plan.maxHoursPerWeek);
  const skills = app.facts.skills?.value.kind === "choices" ? app.facts.skills.value.value : [];
  const essential = match?.essential ?? "insufficient_info";
  const name = cand?.fullName ?? "Applicant";
  const hourlyRate = fromExpectation ?? plan.defaultHourlyRate;
  return {
    wc: {
      id: app.id,
      name,
      availability: av,
      maxWeeklyHours,
      minWeeklyHours: av.minWeeklyHours,
      hourlyRate,
      skills,
      eligible: essential !== "does_not_meet",
      eligibilityNote: essential === "meets" ? undefined : "Essential requirements not yet confirmed",
    },
    member: { id: app.id, applicationId: app.id, name, hourlyRate, rateSource: fromExpectation ? "expectation" : "plan_default", essential, stage: app.stage, maxWeeklyHours },
  };
}

export function buildPool(job: Job, plan: StaffingPlan, mode: PoolMode) {
  const state = db();
  const matches = getJobMatches(job);
  const candidates = new Map(state.candidates.map((c) => [c.id, c]));
  const late = new Set<Application["stage"]>(["shortlisted", "interview", "offer"]);
  const wcs: WorkforceCandidate[] = [];
  const members: PoolMember[] = [];
  for (const app of state.applications) {
    if (app.jobId !== job.id || app.stage === "closed" || app.stage === "hired") continue;
    const match = matches.get(app.id);
    if (mode === "shortlisted" && !late.has(app.stage)) continue;
    if (mode === "meets" && match?.essential !== "meets") continue;
    if (mode === "viable" && match?.essential === "does_not_meet") continue;
    const { wc, member } = toWorkforceCandidate(plan, app, candidates.get(app.candidateId), match);
    wcs.push(wc);
    members.push(member);
  }
  return { wcs, members };
}

export interface SolveOutput {
  alternatives: WorkforcePlanResult[];
  members: PoolMember[];
  shiftCounts: ReturnType<typeof shiftAvailabilityCounts>;
  poolSize: number;
  durationMs: number;
}

export function solvePlan(job: Job, plan: StaffingPlan, mode: PoolMode): SolveOutput {
  const started = performance.now();
  const { wcs, members } = buildPool(job, plan, mode);
  const alternatives = generateAlternatives(plan, wcs);
  const used = new Set(alternatives.flatMap((a) => [...a.candidateIds, ...a.coverage.flatMap((c) => c.pendingConfirmation)]));
  return {
    alternatives,
    members: members.filter((m) => used.has(m.id)),
    shiftCounts: shiftAvailabilityCounts(plan.shifts, wcs),
    poolSize: wcs.length,
    durationMs: Math.round(performance.now() - started),
  };
}
