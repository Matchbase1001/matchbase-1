import type { Candidate, EmploymentType, Job } from "@/lib/domain/types";
import { EMPLOYMENT_TYPE_LABELS, ARRANGEMENT_LABELS } from "@/lib/domain/labels";
import { distanceKm, formatMoney, toAnnual } from "./units";

const RELATED_WORK: Record<EmploymentType, EmploymentType[]> = {
  full_time: ["contract"],
  part_time: ["casual"],
  casual: ["part_time", "temporary"],
  contract: ["full_time", "temporary"],
  temporary: ["casual", "contract"],
  internship: ["temporary"],
  other: [],
};

/** Exact work types align. Neighbouring types, such as casual and part-time, are a partial match. */
export function employmentOverlap(preferred: EmploymentType[], offered: EmploymentType[]): "aligned" | "partial" | "none" {
  if (offered.some((type) => preferred.includes(type))) return "aligned";
  if (offered.some((type) => preferred.some((want) => RELATED_WORK[want]?.includes(type)))) return "partial";
  return "none";
}

export type PreferenceStatus = "aligned" | "partial" | "misaligned" | "unknown";

export interface PreferenceDimension {
  key: "salary" | "hours" | "location" | "employment_type" | "arrangement" | "industry" | "role";
  label: string;
  status: PreferenceStatus;
  explanation: string;
}

export interface CandidateSideResult {
  dimensions: PreferenceDimension[];
  alignedCount: number;
  summary: string;
}

/**
 * Does the job satisfy the candidate's own preferences? Reported as separate
 * explainable dimensions rather than one opaque number.
 */
export function evaluateCandidateSide(job: Job, candidate: Pick<Candidate, "preferences" | "location">): CandidateSideResult {
  const p = candidate.preferences;
  const dims: PreferenceDimension[] = [];

  // Salary. A job that doesn't list pay can't be compared, so it's unknown rather than a mismatch.
  const pay = job.salary;
  if (!pay) {
    dims.push({ key: "salary", label: "Pay", status: "unknown", explanation: "Pay can't be compared because the employer hasn't listed it." });
  } else if (!p.salary) {
    dims.push({ key: "salary", label: "Pay", status: "unknown", explanation: "You haven't set a pay expectation." });
  } else if (p.salary.currency !== pay.currency) {
    dims.push({
      key: "salary",
      label: "Pay",
      status: "unknown",
      explanation: `Pay is in ${pay.currency}; your expectation is in ${p.salary.currency}.`,
    });
  } else {
    const hours = (job.weeklyHours ? (job.weeklyHours.min + job.weeklyHours.max) / 2 : 0) || 38;
    const want = toAnnual(p.salary.amount, p.salary.period, hours);
    const max = toAnnual(pay.max, pay.period, hours);
    const status: PreferenceStatus = max >= want ? "aligned" : max >= want * 0.92 ? "partial" : "misaligned";
    const upTo = formatMoney({ amount: pay.max, currency: pay.currency, period: pay.period });
    dims.push({
      key: "salary",
      label: "Pay",
      status,
      explanation:
        status === "aligned"
          ? `Pays up to ${upTo}, meeting your ${formatMoney(p.salary)} expectation.`
          : `Pays up to ${upTo}, ${status === "partial" ? "slightly " : ""}below your ${formatMoney(p.salary)} expectation.`,
    });
  }

  // Hours
  if (!job.weeklyHours) {
    dims.push({ key: "hours", label: "Weekly hours", status: "unknown", explanation: "This job doesn't list weekly hours." });
  } else if (!p.weeklyHours) {
    dims.push({ key: "hours", label: "Weekly hours", status: "unknown", explanation: "You haven't set preferred hours." });
  } else {
    const jh = job.weeklyHours;
    const overlap = Math.min(p.weeklyHours.max, jh.max) - Math.max(p.weeklyHours.min, jh.min);
    const status: PreferenceStatus = jh.min >= p.weeklyHours.min && jh.max <= p.weeklyHours.max ? "aligned" : overlap >= 0 ? "partial" : "misaligned";
    const jobRange = `${jh.min}–${jh.max} hrs/wk`;
    const yours = `${p.weeklyHours.min}–${p.weeklyHours.max}`;
    dims.push({
      key: "hours",
      label: "Weekly hours",
      status,
      explanation:
        status === "aligned"
          ? `${jobRange} fits your preferred ${yours} hours.`
          : jh.max < p.weeklyHours.min
            ? `${jobRange} is below your preferred ${yours} hours.`
            : jh.min > p.weeklyHours.max
              ? `${jobRange} is above your preferred ${yours} hours.`
              : `${jobRange} partly overlaps your preferred ${yours} hours.`,
    });
  }

  // Arrangement
  if (p.arrangements.length === 0) {
    dims.push({ key: "arrangement", label: "Work arrangement", status: "unknown", explanation: "No arrangement preference set." });
  } else {
    const ok = p.arrangements.includes(job.arrangement);
    dims.push({
      key: "arrangement",
      label: "Work arrangement",
      status: ok ? "aligned" : "misaligned",
      explanation: ok
        ? `${ARRANGEMENT_LABELS[job.arrangement]} matches your preference.`
        : `${ARRANGEMENT_LABELS[job.arrangement]}; you prefer ${p.arrangements.map((a) => ARRANGEMENT_LABELS[a].toLowerCase()).join(" or ")}.`,
    });
  }

  // Location
  if (job.arrangement === "remote") {
    dims.push({ key: "location", label: "Location", status: "aligned", explanation: "Remote role — no commute." });
  } else if (p.maxCommuteKm === undefined) {
    dims.push({ key: "location", label: "Location", status: "unknown", explanation: "No maximum commute set." });
  } else {
    const km = Math.round(distanceKm(candidate.location, job.location));
    const status: PreferenceStatus = km <= p.maxCommuteKm ? "aligned" : km <= p.maxCommuteKm * 1.5 || p.willingToRelocate ? "partial" : "misaligned";
    dims.push({
      key: "location",
      label: "Location",
      status,
      explanation:
        status === "aligned"
          ? `${job.location.city} is about ${km} km away, within your ${p.maxCommuteKm} km limit.`
          : `${job.location.city} is about ${km} km away; your limit is ${p.maxCommuteKm} km${p.willingToRelocate ? " (open to relocating)" : ""}.`,
    });
  }

  // Employment type — aligned if any job type overlaps candidate preferences
  if (p.employmentTypes.length === 0) {
    dims.push({ key: "employment_type", label: "Employment type", status: "unknown", explanation: "No employment type preference set." });
  } else {
    const jobTypes = job.employmentTypes?.length ? job.employmentTypes : [];
    const overlap = employmentOverlap(p.employmentTypes, jobTypes);
    const jobLabel = jobTypes.map((t) => EMPLOYMENT_TYPE_LABELS[t]).join(", ") || "Not set";
    dims.push({
      key: "employment_type",
      label: "Employment type",
      status: overlap === "none" ? "misaligned" : overlap,
      explanation:
        overlap === "aligned"
          ? `${jobLabel} matches your preference.`
          : overlap === "partial"
            ? `${jobLabel} is close to the work type you prefer (${p.employmentTypes.map((t) => EMPLOYMENT_TYPE_LABELS[t].toLowerCase()).join(", ")}).`
            : `${jobLabel}; you prefer ${p.employmentTypes.map((t) => EMPLOYMENT_TYPE_LABELS[t].toLowerCase()).join(", ")}.`,
    });
  }

  // Industry
  if (p.industries.length === 0) {
    dims.push({ key: "industry", label: "Industry", status: "unknown", explanation: "No industry preference set." });
  } else {
    const ok = p.industries.some((i) => i.toLowerCase() === job.industry.toLowerCase());
    dims.push({
      key: "industry",
      label: "Industry",
      status: ok ? "aligned" : "partial",
      explanation: ok ? `${job.industry} is one of your preferred industries.` : `${job.industry} isn't in your preferred industries.`,
    });
  }

  // Role interest
  if (p.desiredTitles.length > 0) {
    const title = job.title.toLowerCase();
    const ok = p.desiredTitles.some((t) =>
      t
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3)
        .some((w) => title.includes(w)),
    );
    dims.push({
      key: "role",
      label: "Role interest",
      status: ok ? "aligned" : "partial",
      explanation: ok ? `Matches roles you're looking for.` : `Different from the roles you listed (${p.desiredTitles.slice(0, 2).join(", ")}).`,
    });
  }

  const alignedCount = dims.filter((d) => d.status === "aligned").length;
  const aligned = dims.filter((d) => d.status === "aligned").map((d) => d.label.toLowerCase());
  const off = dims.filter((d) => d.status === "misaligned" || d.status === "partial");
  const summary =
    off.length === 0
      ? `Aligns with your preferences${aligned.length ? ` (${aligned.join(", ")})` : ""}.`
      : `${aligned.length ? `${capitalise(aligned.slice(0, 3).join(" and "))} align; ` : ""}${off
          .slice(0, 2)
          .map((d) => d.explanation.charAt(0).toLowerCase() + d.explanation.slice(1).replace(/\.$/, ""))
          .join("; ")}.`;

  return { dimensions: dims, alignedCount, summary };
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
