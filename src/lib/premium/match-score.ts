import type { Candidate, CriterionStatus, Job, Requirement } from "@/lib/domain/types";
import { profileToFacts } from "@/lib/forms/questions";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { evaluateCandidateSide, type PreferenceStatus } from "@/lib/matching/two-way";

/**
 * Matchbase Premium score v1.
 *
 * The percentage is a weighted average of categories that have comparable
 * data. A category with no requirement and no profile fact is left out and
 * its weight is redistributed. Unknown and needs-review criteria are not
 * scored. The model is never asked to invent this number.
 *
 * Weights: skills 30, experience 20, qualifications 15, location 15,
 * salary 10, employment preferences 10.
 */
export const PREMIUM_SCORE_METHOD = "matchbase-premium-score-v1" as const;

const WEIGHTS = {
  skills: 30,
  experience: 20,
  qualifications: 15,
  location: 15,
  salary: 10,
  preferences: 10,
} as const;

export type ScoreCategoryKey = keyof typeof WEIGHTS;

export interface ScoreCategory {
  key: ScoreCategoryKey;
  label: string;
  /** 0–100 when this category had something to compare. */
  score: number | null;
  weight: number;
  detail: string;
  standouts: string[];
  gaps: string[];
}

export interface MatchScore {
  method: typeof PREMIUM_SCORE_METHOD;
  /** Null when nothing on the profile could be compared with the job. */
  percent: number | null;
  categories: ScoreCategory[];
  standouts: string[];
  gaps: string[];
  improvements: string[];
}

const LABELS: Record<ScoreCategoryKey, string> = {
  skills: "Skills alignment",
  experience: "Experience alignment",
  qualifications: "Qualification alignment",
  location: "Location compatibility",
  salary: "Salary compatibility",
  preferences: "Employment preference compatibility",
};

function criterionPoints(status: CriterionStatus): number | null {
  if (status === "met") return 100;
  if (status === "partial") return 55;
  if (status === "not_met") return 0;
  return null;
}

function preferencePoints(status: PreferenceStatus): number | null {
  if (status === "aligned") return 100;
  if (status === "partial") return 55;
  if (status === "misaligned") return 0;
  return null;
}

function average(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .filter((word) => word.length > 3);
}

function categoryFor(requirement: Requirement): ScoreCategoryKey | null {
  if (requirement.attribute === "skills" || requirement.attribute === "industry_experience") return "skills";
  if (requirement.attribute === "years_experience") return "experience";
  if (requirement.attribute === "qualifications" || requirement.attribute === "drivers_licence" || requirement.spec.type === "qualification") return "qualifications";
  if (requirement.attribute === "location" || requirement.spec.type === "location_radius") return "location";
  if (requirement.attribute === "salary_expectation" || requirement.spec.type === "salary_range") return "salary";
  return null;
}

function blank(key: ScoreCategoryKey): ScoreCategory {
  return { key, label: LABELS[key], score: null, weight: WEIGHTS[key], detail: "", standouts: [], gaps: [] };
}

export function scorePremiumMatch(candidate: Candidate, job: Job): MatchScore {
  const facts = profileToFacts(candidate);
  const employer = evaluateApplication(
    {
      applicationId: `premium-${candidate.id}`,
      jobId: job.id,
      requirementsVersion: job.requirementsVersion,
      requirements: job.requirements,
      facts,
    },
    { jobCountry: job.location.country, hoursPerWeek: job.weeklyHours ? (job.weeklyHours.min + job.weeklyHours.max) / 2 : 38 },
  );
  const side = evaluateCandidateSide(job, candidate);
  const buckets = {
    skills: blank("skills"),
    experience: blank("experience"),
    qualifications: blank("qualifications"),
    location: blank("location"),
    salary: blank("salary"),
    preferences: blank("preferences"),
  };
  const points: Record<ScoreCategoryKey, number[]> = {
    skills: [],
    experience: [],
    qualifications: [],
    location: [],
    salary: [],
    preferences: [],
  };

  for (const criterion of employer.criteria) {
    const requirement = job.requirements.find((item) => item.id === criterion.requirementId);
    if (!requirement) continue;
    const key = categoryFor(requirement);
    const score = criterionPoints(criterion.status);
    if (!key || score === null) continue;
    points[key].push(score);
    const line = criterion.explanation.startsWith(requirement.label) ? criterion.explanation : `${requirement.label}: ${criterion.explanation}`;
    if (score >= 100) buckets[key].standouts.push(line);
    else if (score === 0) buckets[key].gaps.push(line);
  }

  const preferenceKeys = [
    ["location", "location"],
    ["salary", "salary"],
    ["hours", "preferences"],
    ["employment_type", "preferences"],
    ["arrangement", "preferences"],
    ["industry", "preferences"],
    ["role", "preferences"],
  ] as const;
  for (const [dimensionKey, category] of preferenceKeys) {
    if (points[category].length && category !== "preferences") continue;
    const dimension = side.dimensions.find((item) => item.key === dimensionKey);
    const score = dimension ? preferencePoints(dimension.status) : null;
    if (!dimension || score === null) continue;
    points[category].push(score);
    if (score >= 100) buckets[category].standouts.push(dimension.explanation);
    else if (score === 0) buckets[category].gaps.push(dimension.explanation);
    if (category === "preferences") buckets.preferences.detail = [buckets.preferences.detail, dimension.explanation].filter(Boolean).join(" ");
  }

  if (!points.experience.length && candidate.experience.length) {
    const wanted = new Set(tokens(job.title));
    const hits = candidate.experience.filter((role) => tokens(role.title).some((word) => wanted.has(word)));
    const score = Math.round((hits.length / candidate.experience.length) * 100);
    points.experience.push(score);
    buckets.experience.detail = hits.length
      ? `Role titles that share words with “${job.title}”: ${hits.map((role) => role.title).join(", ")}.`
      : `None of your saved role titles share a significant word with “${job.title}”.`;
    if (hits.length) buckets.experience.standouts.push(buckets.experience.detail);
    else buckets.experience.gaps.push(buckets.experience.detail);
  }

  if (!points.skills.length && candidate.skills.length) {
    const haystack = tokens(`${job.title} ${job.description} ${job.responsibilities.join(" ")}`);
    const hits = candidate.skills.filter((skill) => tokens(skill).some((word) => haystack.includes(word)));
    const score = Math.round((hits.length / candidate.skills.length) * 100);
    points.skills.push(score);
    buckets.skills.detail = hits.length
      ? `Skills named on your profile that also appear in the job text: ${hits.join(", ")}.`
      : "None of the skills on your profile appear in the job title, description, or responsibilities.";
    if (hits.length) buckets.skills.standouts.push(buckets.skills.detail);
    else buckets.skills.gaps.push(buckets.skills.detail);
  }

  const categories = (Object.keys(WEIGHTS) as ScoreCategoryKey[]).map((key) => {
    const score = average(points[key]);
    const bucket = buckets[key];
    bucket.score = score;
    if (!bucket.detail) {
      bucket.detail = score === null
        ? "Not scored. The job or your profile does not have comparable information for this category."
        : bucket.standouts[0] ?? bucket.gaps[0] ?? "Compared with the requirements saved on this job.";
    }
    return bucket;
  });

  const known = categories.filter((item) => item.score !== null);
  const weight = known.reduce((sum, item) => sum + item.weight, 0);
  const percent = weight === 0 ? null : Math.round(known.reduce((sum, item) => sum + item.score! * item.weight, 0) / weight);
  const standouts = categories.flatMap((item) => item.standouts);
  const gaps = categories.flatMap((item) => item.gaps);
  return {
    method: PREMIUM_SCORE_METHOD,
    percent,
    categories,
    standouts,
    gaps,
    improvements: gaps.map((gap) => `If this is true for you, add it to your profile or application: ${gap}`),
  };
}
