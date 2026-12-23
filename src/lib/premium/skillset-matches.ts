import type { Candidate, Job } from "@/lib/domain/types";
import { scorePremiumMatch, type MatchScore } from "@/lib/premium/match-score";

export interface SkillsetMatchRow {
  job: Job;
  orgName: string;
  score: MatchScore;
  reasons: string[];
  gaps: string[];
}

export function profileReadyForSkillsetMatch(candidate: Candidate): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!candidate.skills.length) missing.push("skills");
  if (!candidate.experience.length) missing.push("employment history");
  if (!candidate.yearsExperience && !candidate.experience.length) missing.push("experience");
  return { ready: missing.length === 0, missing };
}

export function rankSkillsetMatches(candidate: Candidate, jobs: { job: Job; orgName: string }[]): SkillsetMatchRow[] {
  return jobs
    .map(({ job, orgName }) => {
      const score = scorePremiumMatch(candidate, job);
      const reasons = [
        ...score.categories.filter((category) => category.key === "skills" || category.key === "experience").flatMap((category) => category.standouts),
        ...score.standouts.filter((line) => /skill|experience|role|employ/i.test(line)),
      ].filter((line, index, all) => all.indexOf(line) === index);
      const gaps = [
        ...score.categories.filter((category) => category.key === "skills" || category.key === "experience").flatMap((category) => category.gaps),
        ...score.gaps.filter((line) => /skill|experience|role|employ/i.test(line)),
      ].filter((line, index, all) => all.indexOf(line) === index);
      return { job, orgName, score, reasons: reasons.slice(0, 4), gaps: gaps.slice(0, 3) };
    })
    .filter((row) => row.score.percent !== null)
    .sort((a, b) => (b.score.percent ?? -1) - (a.score.percent ?? -1) || a.job.title.localeCompare(b.job.title));
}
