import type { Candidate, Job } from "@/lib/domain/types";
import { toAnnual } from "@/lib/matching/units";
import type { PremiumSearchPrefs } from "@/lib/premium/types";
import { scorePremiumMatch } from "@/lib/premium/match-score";

export function jobText(job: Job): string {
  return `${job.title} ${job.industry} ${job.description} ${job.responsibilities.join(" ")} ${job.location.city} ${job.location.label}`.toLowerCase();
}

export function matchesPremiumPrefs(job: Job, prefs: PremiumSearchPrefs): boolean {
  const text = jobText(job);
  if (prefs.query && !text.includes(prefs.query.toLowerCase())) return false;
  if (prefs.industry && !job.industry.toLowerCase().includes(prefs.industry.toLowerCase())) return false;
  if (prefs.title && !job.title.toLowerCase().includes(prefs.title.toLowerCase())) return false;
  if (prefs.location && !`${job.location.city} ${job.location.label}`.toLowerCase().includes(prefs.location.toLowerCase())) return false;
  if (prefs.arrangement && job.arrangement !== prefs.arrangement) return false;
  if (prefs.employmentType && !job.employmentTypes.includes(prefs.employmentType as Job["employmentTypes"][number])) return false;
  if (prefs.skill && !text.includes(prefs.skill.toLowerCase())) return false;
  if (prefs.postedWithinDays && job.publishedAt) {
    const age = Date.now() - new Date(job.publishedAt).getTime();
    if (age > prefs.postedWithinDays * 86_400_000) return false;
  }
  if (prefs.minSalary && job.salary) {
    const hours = job.weeklyHours ? (job.weeklyHours.min + job.weeklyHours.max) / 2 : 38;
    const offered = toAnnual(job.salary.max, job.salary.period, hours);
    if (offered < prefs.minSalary) return false;
  }
  return true;
}

export function explainRecommendation(candidate: Candidate, job: Job, signals: { jobId: string; kind: string }[]): string {
  const reasons: string[] = [];
  if (candidate.preferences.desiredTitles.some((title) => job.title.toLowerCase().includes(title.toLowerCase()))) {
    reasons.push(`The title overlaps a role you said you want (${candidate.preferences.desiredTitles.join(", ")}).`);
  }
  if (candidate.preferences.industries.some((industry) => job.industry.toLowerCase().includes(industry.toLowerCase()))) {
    reasons.push(`The industry matches one you saved (${job.industry}).`);
  }
  const dismissed = new Set(signals.filter((row) => row.kind === "dismissed").map((row) => row.jobId));
  if (dismissed.size) reasons.push("Jobs you dismissed are left out of this list.");
  const score = scorePremiumMatch(candidate, job);
  if (score.percent !== null) reasons.push(`Documented match score ${score.percent}% (${score.method}).`);
  if (!reasons.length) reasons.push("It is an open job that passed the filters you set.");
  return reasons.join(" ");
}
