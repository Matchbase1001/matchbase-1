import type { EvidenceSource, QualificationFact, WeeklyAvailability } from "@/lib/domain/types";
import type { Employee, EmployeeStatus, ShiftDemand } from "@/lib/domain/workforce";
import { internalOption, type OptionCode } from "@/lib/workforce/coverage";

/** The same blocks createShift refuses. Availability alone is not one of them. */
const BLOCKED: OptionCode[] = [
  "employment_dates",
  "not_active",
  "wrong_workplace",
  "missing_skill",
  "qualification_missing",
  "qualification_expired",
  "approved_leave",
  "conflict",
  "weekly_max",
];

export interface DraftCoveragePerson {
  id: string;
  fullName: string;
  roleTitle: string;
  orgId: string;
  workplaceIds: string[];
  skills: string[];
  qualifications: { name: string; expiresAt?: string; source: EvidenceSource }[];
  status: EmployeeStatus;
  startDate: string;
  endDate?: string;
  availability?: WeeklyAvailability;
  leave: { startsAt: string; endsAt: string; status: "pending" | "approved" | "declined" | "withdrawn" }[];
  maxWeeklyHours?: number;
  rulesVerified?: boolean;
}

export interface DraftCoverageAssignment {
  employeeId: string;
  shiftId: string;
  startsAt: string;
  endsAt: string;
  status?: string;
}

export type DraftPersonGroup = "available" | "partly" | "unconfirmed" | "unavailable";

export interface DraftPersonRow {
  employeeId: string;
  name: string;
  roleTitle: string;
  group: DraftPersonGroup;
  reason: string;
  selectable: boolean;
}

export interface DraftShiftWindow {
  workplaceId: string;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
}

/**
 * People for a shift that does not exist yet. Uses the same eligibility check as a saved shift.
 * Unknown and flexible finish stay unconfirmed. A partial overlap stays partly available.
 */
export function peopleForDraftShift(people: readonly DraftCoveragePerson[], assignments: readonly DraftCoverageAssignment[], draft: DraftShiftWindow): DraftPersonRow[] {
  if (!draft.startsAt || !draft.endsAt || new Date(draft.endsAt).getTime() <= new Date(draft.startsAt).getTime()) return [];
  const shift = probeShift(draft);
  const rows = people.map((person) => {
    const option = internalOption(asEmployee(person), shift, [...assignments]);
    const group = groupOf(option.status);
    return {
      employeeId: person.id,
      name: person.fullName,
      roleTitle: person.roleTitle,
      group,
      reason: reasonFor(option.reasons, group),
      selectable: !option.codes.some((code) => BLOCKED.includes(code)),
    };
  });
  const order: Record<DraftPersonGroup, number> = { available: 0, partly: 1, unconfirmed: 2, unavailable: 3 };
  return rows.sort((a, b) => order[a.group] - order[b.group] || a.name.localeCompare(b.name));
}

function groupOf(status: ReturnType<typeof internalOption>["status"]): DraftPersonGroup {
  if (status === "eligible_full") return "available";
  if (status === "eligible_partial") return "partly";
  if (status === "needs_confirmation" || status === "unverified") return "unconfirmed";
  return "unavailable";
}

function reasonFor(reasons: string[], group: DraftPersonGroup): string {
  const text = reasons.map(shortReason).find((reason) => reason.length > 0);
  if (text) return text;
  if (group === "available") return "Available for these hours";
  if (group === "partly") return "Only partly available for these hours";
  if (group === "unconfirmed") return "Availability is not confirmed";
  return "Not available for these hours";
}

function shortReason(reason: string): string {
  const trimmed = reason.replace(/^\d{4}-\d{2}-\d{2}:\s*/, "").trim();
  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function probeShift(draft: DraftShiftWindow): ShiftDemand {
  return {
    id: "draft",
    orgId: "draft",
    workplaceId: draft.workplaceId,
    workplaceLabel: draft.workplaceLabel,
    roleTitle: draft.roleTitle,
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    startsAt: draft.startsAt,
    endsAt: draft.endsAt,
    timezone: draft.timezone,
    requiredHeadcount: 1,
    breaks: [],
    status: "draft",
    revision: 1,
    createdBy: "draft",
    createdAt: draft.startsAt,
    updatedAt: draft.startsAt,
  };
}

function asEmployee(person: DraftCoveragePerson): Employee {
  const qualifications: QualificationFact[] = person.qualifications.map((item) => ({
    name: item.name,
    expiresAt: item.expiresAt,
    source: item.source,
  }));
  return {
    id: person.id,
    orgId: person.orgId,
    fullName: person.fullName,
    email: "",
    workplaceIds: person.workplaceIds,
    roleTitle: person.roleTitle,
    skills: person.skills,
    qualifications,
    employmentTypes: [],
    startDate: person.startDate,
    endDate: person.endDate,
    status: person.status,
    availability: person.availability,
    leave: person.leave.map((item, index) => ({
      id: `leave_${person.id}_${index}`,
      employeeId: person.id,
      kind: "annual",
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      status: item.status,
    })),
    maxWeeklyHours: person.maxWeeklyHours,
    rulesVerified: person.rulesVerified,
    version: 1,
    createdAt: person.startDate,
    updatedAt: person.startDate,
  };
}
