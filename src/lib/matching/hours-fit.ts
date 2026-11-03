import { totalAvailableHours } from "@/lib/domain/time";
import type { WeeklyAvailability } from "@/lib/domain/types";

/**
 * Compares a vacancy's required weekly hours with what the candidate has
 * shared. Missing either side is unknown — never treated as a mismatch.
 */
export type HoursFitStatus = "aligned" | "partial" | "misaligned" | "unknown";

export interface HoursFit {
  status: HoursFitStatus;
  explanation: string;
}

const STATUS_ORDER: Record<HoursFitStatus, number> = {
  aligned: 0,
  partial: 1,
  unknown: 2,
  misaligned: 3,
};

export function compareHoursFitStatus(a: HoursFitStatus, b: HoursFitStatus): number {
  return STATUS_ORDER[a] - STATUS_ORDER[b];
}

export function hoursFit(args: {
  jobHours?: { min: number; max: number };
  preferredHours?: { min: number; max: number };
  availability?: WeeklyAvailability;
}): HoursFit {
  const job = args.jobHours;
  if (!job) return { status: "unknown", explanation: "This vacancy doesn't list weekly hours." };

  const jobRange = `${job.min}–${job.max} hrs/wk`;

  if (args.preferredHours) {
    const p = args.preferredHours;
    const overlap = Math.min(p.max, job.max) - Math.max(p.min, job.min);
    const status: HoursFitStatus = job.min >= p.min && job.max <= p.max ? "aligned" : overlap >= 0 ? "partial" : "misaligned";
    const yours = `${p.min}–${p.max}`;
    return {
      status,
      explanation:
        status === "aligned"
          ? `${jobRange} fits their preferred ${yours} hours.`
          : job.max < p.min
            ? `${jobRange} is below their preferred ${yours} hours.`
            : job.min > p.max
              ? `${jobRange} is above their preferred ${yours} hours.`
              : `${jobRange} partly overlaps their preferred ${yours} hours.`,
    };
  }

  if (args.availability) {
    const available = totalAvailableHours(args.availability);
    if (available <= 0) {
      return { status: "unknown", explanation: "Weekly hours can't be compared from availability yet." };
    }
    if (available >= job.min && available <= job.max * 1.25) {
      return { status: "aligned", explanation: `About ${available} hrs of shared availability covers ${jobRange}.` };
    }
    if (available >= job.min * 0.75) {
      return { status: "partial", explanation: `About ${available} hrs of shared availability partly covers ${jobRange}.` };
    }
    return { status: "misaligned", explanation: `About ${available} hrs of shared availability is below ${jobRange}.` };
  }

  return { status: "unknown", explanation: "Candidate hasn't shared preferred hours or usable availability totals." };
}
