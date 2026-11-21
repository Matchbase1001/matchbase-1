import type { Candidate, Weekday } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { coversSlot } from "@/lib/domain/time";
import { zonedParts } from "@/lib/workforce/intervals";

export interface GapShift {
  startsAt: string;
  endsAt: string;
  timezone: string;
  roleTitle: string;
  requiredSkills: string[];
  requiredQualifications: string[];
}

export interface ExternalGapMatch {
  candidateId: string;
  reasons: string[];
}

/**
 * Discoverable people whose Hiring availability actually covers this shift.
 * Current employees of the organisation are excluded. Unknown and partial overlap are not counted as a match.
 */
export function externalGapMatches(shift: GapShift, candidates: readonly Candidate[], employeeCandidateIds: readonly string[]): ExternalGapMatch[] {
  const employed = new Set(employeeCandidateIds);
  const slot = shiftSlot(shift);
  if (!slot) return [];
  const matches: ExternalGapMatch[] = [];
  for (const candidate of candidates) {
    if (employed.has(candidate.id)) continue;
    if (!candidate.marketplace.discoverable || candidate.marketplace.paused || candidate.applicantOnly) continue;
    const coverage = coversSlot(candidate.availability, slot);
    if (coverage.status !== "available") continue;
    const missingSkills = shift.requiredSkills.filter((skill) => !hasSkill(candidate, skill));
    if (missingSkills.length) continue;
    const missingQualifications = shift.requiredQualifications.filter((name) => !hasCurrentQualification(candidate, name, shift.startsAt));
    if (missingQualifications.length) continue;
    const reasons = ["Available for this time"];
    if (shift.requiredSkills.length) reasons.push(`Skills: ${shift.requiredSkills.join(", ")}`);
    if (shift.requiredQualifications.length) reasons.push(`Qualifications: ${shift.requiredQualifications.join(", ")}`);
    matches.push({ candidateId: candidate.id, reasons });
  }
  return matches;
}

function shiftSlot(shift: GapShift): { day: Weekday; start: number; end: number } | null {
  const start = zonedParts(shift.startsAt, shift.timezone || "UTC");
  const end = zonedParts(shift.endsAt, shift.timezone || "UTC");
  if (start.date !== end.date) return null;
  if (end.minutes <= start.minutes) return null;
  return { day: WEEKDAYS[start.weekday] ?? "mon", start: start.minutes, end: end.minutes };
}

function hasSkill(candidate: Candidate, skill: string) {
  const key = skill.toLowerCase();
  if (candidate.skills.some((item) => item.toLowerCase() === key)) return true;
  return candidate.experience.some((entry) => entry.skills?.some((item) => item.toLowerCase() === key));
}

function hasCurrentQualification(candidate: Candidate, name: string, at: string) {
  const fact = candidate.qualifications.find((item) => item.name.toLowerCase() === name.toLowerCase());
  if (!fact) return false;
  if (fact.expiresAt && fact.expiresAt.slice(0, 10) < at.slice(0, 10)) return false;
  return true;
}

export function gapWeekday(shift: Pick<GapShift, "startsAt" | "timezone">): Weekday {
  const start = zonedParts(shift.startsAt, shift.timezone || "UTC");
  return WEEKDAYS[start.weekday] ?? "mon";
}
