/**
 * "What changes?" impact previews — pure planned-effect summaries for
 * roster publish, leave decisions, employment-term edits, and offboarding.
 * Revalidate at execution by comparing planned vs current fingerprints.
 */

import type {
  Employee,
  ExtraHoursRequest,
  LeaveRecord,
  OffboardingCase,
  PayRun,
  ShiftAssignment,
  ShiftDemand,
  ShiftSwapRequest,
  Timesheet,
} from "@/lib/domain/workforce";
import { overlaps } from "@/lib/workforce/intervals";
import {
  planOffboardingExecuteEffects,
  type OffboardingExecuteEffects,
} from "@/lib/workforce/offboarding";

export type WhatChangesCategory =
  | "people"
  | "shifts"
  | "requests"
  | "pay"
  | "access"
  | "notifications";

export type WhatChangesItem = {
  category: WhatChangesCategory;
  label: string;
  detail?: string;
  id?: string;
};

export type WhatChangesKind = "roster_publish" | "leave_decision" | "employment_terms" | "offboarding";

export type WhatChangesPreview = {
  kind: WhatChangesKind;
  title: string;
  summary: string;
  items: WhatChangesItem[];
  /** Stable digest of planned effects — compare at execution time. */
  plannedFingerprint: string;
  plannedAt: string;
};

const CATEGORY_ORDER: WhatChangesCategory[] = [
  "people",
  "shifts",
  "requests",
  "pay",
  "access",
  "notifications",
];

export function fingerprintWhatChangesItems(items: WhatChangesItem[]): string {
  const lines = [...items]
    .map((i) => `${i.category}|${i.id ?? ""}|${i.label}|${i.detail ?? ""}`)
    .sort((a, b) => a.localeCompare(b));
  // Simple non-crypto digest — enough to detect drift before execute.
  let h = 0;
  const joined = lines.join("\n");
  for (let i = 0; i < joined.length; i++) {
    h = (Math.imul(31, h) + joined.charCodeAt(i)) | 0;
  }
  return `wc_${(h >>> 0).toString(16)}_${lines.length}`;
}

export function sortWhatChangesItems(items: WhatChangesItem[]): WhatChangesItem[] {
  return [...items].sort((a, b) => {
    const ac = CATEGORY_ORDER.indexOf(a.category);
    const bc = CATEGORY_ORDER.indexOf(b.category);
    if (ac !== bc) return ac - bc;
    return a.label.localeCompare(b.label);
  });
}

/** Compare a previously shown preview against a freshly computed one. */
export function revalidateWhatChanges(
  planned: Pick<WhatChangesPreview, "plannedFingerprint" | "items">,
  current: Pick<WhatChangesPreview, "plannedFingerprint" | "items">,
): { stillValid: boolean; diverged: string[] } {
  if (planned.plannedFingerprint === current.plannedFingerprint) {
    return { stillValid: true, diverged: [] };
  }
  const plannedKeys = new Set(planned.items.map((i) => `${i.category}:${i.label}`));
  const currentKeys = new Set(current.items.map((i) => `${i.category}:${i.label}`));
  const diverged: string[] = [];
  for (const k of plannedKeys) {
    if (!currentKeys.has(k)) diverged.push(`removed: ${k}`);
  }
  for (const k of currentKeys) {
    if (!plannedKeys.has(k)) diverged.push(`added: ${k}`);
  }
  if (!diverged.length) diverged.push("fingerprint changed");
  return { stillValid: false, diverged };
}

/** User-facing copy when execute is blocked because the preview fingerprint drifted. */
export const STALE_WHAT_CHANGES_MESSAGE =
  "What changes? drifted since preview — review the updated preview, then confirm again.";

/**
 * Compare a client-held planned fingerprint to a freshly computed preview.
 * Missing plannedFingerprint is treated as valid (preview not yet shown / legacy callers).
 */
export function compareWhatChangesFingerprint(
  plannedFingerprint: string | undefined,
  current: Pick<WhatChangesPreview, "plannedFingerprint" | "items">,
): { stillValid: boolean; diverged: string[] } {
  if (!plannedFingerprint) return { stillValid: true, diverged: [] };
  if (plannedFingerprint === current.plannedFingerprint) {
    return { stillValid: true, diverged: [] };
  }
  const check = revalidateWhatChanges({ plannedFingerprint, items: [] }, current);
  return {
    stillValid: false,
    diverged: check.diverged.length ? check.diverged : ["fingerprint changed"],
  };
}

function liveAssignment(a: ShiftAssignment): boolean {
  return a.status !== "declined" && a.status !== "withdrawn";
}

export type RosterPublishWhatChangesInput = {
  orgId: string;
  /** Draft shifts that would publish. */
  draftShifts: ShiftDemand[];
  assignments: ShiftAssignment[];
  employees: Employee[];
  swaps?: ShiftSwapRequest[];
  extraHours?: ExtraHoursRequest[];
  timesheets?: Timesheet[];
  payRuns?: PayRun[];
  now?: string;
};

/** Impact of publishing the given draft shifts. */
export function previewRosterPublishChanges(input: RosterPublishWhatChangesInput): WhatChangesPreview {
  const now = input.now ?? new Date().toISOString();
  const drafts = input.draftShifts.filter((s) => s.orgId === input.orgId && s.status === "draft");
  const draftIds = new Set(drafts.map((s) => s.id));
  const empById = new Map(input.employees.filter((e) => e.orgId === input.orgId).map((e) => [e.id, e]));
  const items: WhatChangesItem[] = [];

  const people = new Map<string, string>();
  for (const a of input.assignments) {
    if (a.orgId !== input.orgId || !draftIds.has(a.shiftId) || !liveAssignment(a)) continue;
    const emp = empById.get(a.employeeId);
    if (!emp) continue;
    people.set(emp.id, emp.fullName);
  }
  for (const [id, name] of people) {
    items.push({ category: "people", id, label: name, detail: "Assigned on a draft that will publish" });
  }

  for (const s of drafts) {
    items.push({
      category: "shifts",
      id: s.id,
      label: `${s.roleTitle} · ${s.workplaceLabel}`,
      detail: `${s.startsAt.slice(0, 16).replace("T", " ")} → published`,
    });
  }

  for (const e of empById.values()) {
    for (const leave of e.leave ?? []) {
      if (leave.status !== "approved" && leave.status !== "pending") continue;
      const hits = drafts.some((s) => overlaps(leave, s));
      if (!hits) continue;
      items.push({
        category: "requests",
        id: leave.id,
        label: `${e.fullName} · ${leave.kind} (${leave.status})`,
        detail: "Overlaps a shift being published",
      });
    }
  }

  for (const swap of input.swaps ?? []) {
    if (swap.orgId !== input.orgId) continue;
    if (swap.status !== "requested" && swap.status !== "accepted") continue;
    if (!draftIds.has(swap.shiftId)) continue;
    items.push({
      category: "requests",
      id: swap.id,
      label: `Open swap on ${swap.shiftId}`,
      detail: `Status ${swap.status} — still needs decide after publish`,
    });
  }

  for (const xhr of input.extraHours ?? []) {
    if (xhr.orgId !== input.orgId || xhr.status !== "pending") continue;
    if (!draftIds.has(xhr.shiftId)) continue;
    items.push({
      category: "requests",
      id: xhr.id,
      label: `Pending extra hours · ${empById.get(xhr.employeeId)?.fullName ?? xhr.employeeId}`,
      detail: "Request tied to a draft being published",
    });
  }

  const windowStart = drafts.reduce((min, s) => (s.startsAt < min ? s.startsAt : min), drafts[0]?.startsAt ?? now);
  const windowEnd = drafts.reduce((max, s) => (s.endsAt > max ? s.endsAt : max), drafts[0]?.endsAt ?? now);
  for (const pr of input.payRuns ?? []) {
    if (pr.orgId !== input.orgId) continue;
    if (pr.status !== "draft" && pr.status !== "calculated" && pr.status !== "needs_recalculation") continue;
    const periodStart = pr.periodStartsAt.slice(0, 10);
    const periodEnd = pr.periodEndsAt.slice(0, 10);
    if (periodStart > windowEnd.slice(0, 10) || periodEnd < windowStart.slice(0, 10)) continue;
    items.push({
      category: "pay",
      id: pr.id,
      label: `Pay run ${pr.status} · ${periodStart} – ${periodEnd}`,
      detail: "Draft/calc may need refresh after publish",
    });
  }

  for (const ts of input.timesheets ?? []) {
    if (ts.orgId !== input.orgId || !ts.shiftId || !draftIds.has(ts.shiftId)) continue;
    if (ts.status === "approved" || ts.consumedByPayRunId) {
      items.push({
        category: "pay",
        id: ts.id,
        label: `Timesheet ${ts.status} on publishing shift`,
        detail: "Planned roster change may diverge from already recorded time",
      });
    }
  }

  if (people.size > 0 || drafts.length > 0) {
    items.push({
      category: "notifications",
      label: `Notify ${people.size} assigned worker${people.size === 1 ? "" : "s"}`,
      detail: "In-app workplace notifications for newly published shifts",
    });
  }

  const sorted = sortWhatChangesItems(items);
  return {
    kind: "roster_publish",
    title: "What changes?",
    summary:
      drafts.length === 0
        ? "No draft shifts in scope."
        : `Publishing ${drafts.length} draft shift${drafts.length === 1 ? "" : "s"} affects ${people.size} people.`,
    items: sorted,
    plannedFingerprint: fingerprintWhatChangesItems(sorted),
    plannedAt: now,
  };
}

export type LeaveDecisionWhatChangesInput = {
  orgId: string;
  employee: Employee;
  leave: LeaveRecord;
  approve: boolean;
  assignments: ShiftAssignment[];
  shifts: ShiftDemand[];
  now?: string;
};

/** Impact of approving/declining leave (coverage only — no entitlement invented). */
export function previewLeaveDecisionChanges(input: LeaveDecisionWhatChangesInput): WhatChangesPreview {
  const now = input.now ?? new Date().toISOString();
  const items: WhatChangesItem[] = [];
  const { employee, leave, approve } = input;

  items.push({
    category: "people",
    id: employee.id,
    label: employee.fullName,
    detail: approve ? `Marked ${leave.kind} approved` : `Leave ${leave.kind} declined`,
  });

  if (approve) {
    const affected = input.assignments.filter(
      (a) =>
        a.orgId === input.orgId &&
        a.employeeId === employee.id &&
        liveAssignment(a) &&
        overlaps(leave, a),
    );
    for (const a of affected) {
      const shift = input.shifts.find((s) => s.id === a.shiftId);
      items.push({
        category: "shifts",
        id: a.id,
        label: shift ? `${shift.roleTitle} · ${shift.workplaceLabel}` : a.shiftId,
        detail: "Overlaps approved leave — coverage/gaps will recompute",
      });
    }
    items.push({
      category: "requests",
      id: leave.id,
      label: "Leave decision recorded",
      detail: "Pending → approved (no paid balance asserted)",
    });
    items.push({
      category: "notifications",
      label: "Notify employee of approval",
      detail: "My Job · Requests",
    });
    if (affected.length) {
      items.push({
        category: "notifications",
        label: "Gap alerts may queue",
        detail: "Uncovered intervals after leave",
      });
    }
  } else {
    items.push({
      category: "requests",
      id: leave.id,
      label: "Leave declined",
      detail: "No roster change",
    });
    items.push({
      category: "notifications",
      label: "Notify employee of decline",
    });
  }

  const sorted = sortWhatChangesItems(items);
  return {
    kind: "leave_decision",
    title: "What changes?",
    summary: approve
      ? `Approving leave for ${employee.fullName} may open coverage gaps.`
      : `Declining leave for ${employee.fullName} leaves the roster unchanged.`,
    items: sorted,
    plannedFingerprint: fingerprintWhatChangesItems(sorted),
    plannedAt: now,
  };
}

export type EmploymentTermChangeWhatChangesInput = {
  orgId: string;
  employee: Employee;
  before: { roleTitle?: string; hourlyRateCents?: number; employmentTypes?: string[]; workplaceIds?: string[] };
  after: { roleTitle?: string; hourlyRateCents?: number; employmentTypes?: string[]; workplaceIds?: string[] };
  draftPayRuns?: PayRun[];
  now?: string;
};

/** Impact of employment-term field changes (presentation only). */
export function previewEmploymentTermChanges(input: EmploymentTermChangeWhatChangesInput): WhatChangesPreview {
  const now = input.now ?? new Date().toISOString();
  const items: WhatChangesItem[] = [];
  const { employee, before, after } = input;

  items.push({
    category: "people",
    id: employee.id,
    label: employee.fullName,
    detail: "Employment terms update",
  });

  if (before.roleTitle !== after.roleTitle && after.roleTitle != null) {
    items.push({
      category: "people",
      label: `Role: ${before.roleTitle ?? "—"} → ${after.roleTitle}`,
    });
  }
  if (before.hourlyRateCents !== after.hourlyRateCents && after.hourlyRateCents != null) {
    items.push({
      category: "pay",
      label: "Hourly rate change",
      detail: "Draft calcs using the prior rate may need recalculation",
    });
  }
  if (
    after.employmentTypes &&
    JSON.stringify(before.employmentTypes ?? []) !== JSON.stringify(after.employmentTypes)
  ) {
    items.push({
      category: "people",
      label: `Employment types → ${after.employmentTypes.join(", ")}`,
    });
  }
  if (
    after.workplaceIds &&
    JSON.stringify([...(before.workplaceIds ?? [])].sort()) !== JSON.stringify([...after.workplaceIds].sort())
  ) {
    items.push({
      category: "access",
      label: "Workplace assignment change",
      detail: "Schedule eligibility and team rooms follow workplaces",
    });
  }

  for (const pr of input.draftPayRuns ?? []) {
    if (pr.orgId !== input.orgId) continue;
    if (pr.status !== "draft" && pr.status !== "calculated" && pr.status !== "needs_recalculation") continue;
    items.push({
      category: "pay",
      id: pr.id,
      label: `Draft pay run ${pr.periodStartsAt.slice(0, 10)} – ${pr.periodEndsAt.slice(0, 10)}`,
      detail: "May need recalculation after term change",
    });
  }

  items.push({
    category: "notifications",
    label: "No automatic marketplace notification",
    detail: "Internal employment record only",
  });

  const sorted = sortWhatChangesItems(items);
  return {
    kind: "employment_terms",
    title: "What changes?",
    summary: `Updating terms for ${employee.fullName}.`,
    items: sorted,
    plannedFingerprint: fingerprintWhatChangesItems(sorted),
    plannedAt: now,
  };
}

export type OffboardingWhatChangesInput = {
  orgId: string;
  employee: Employee;
  case_: Pick<OffboardingCase, "effectiveEndDate" | "futureShiftsDisposition" | "retainOrgMembership" | "status">;
  assignments: ShiftAssignment[];
  pendingLeave?: LeaveRecord[];
  pendingExtraHours?: ExtraHoursRequest[];
  pendingSwaps?: ShiftSwapRequest[];
  draftPayRuns?: PayRun[];
  now?: string;
  effects?: OffboardingExecuteEffects;
};

/** Impact preview for offboarding execute (does not run execute). */
export function previewOffboardingChanges(input: OffboardingWhatChangesInput): WhatChangesPreview {
  const now = input.now ?? new Date().toISOString();
  const effects =
    input.effects ??
    planOffboardingExecuteEffects(input.case_.futureShiftsDisposition, input.case_.effectiveEndDate, new Date(now), {
      retainOrgMembership: input.case_.retainOrgMembership,
    });
  const items: WhatChangesItem[] = [];
  const { employee } = input;

  items.push({
    category: "people",
    id: employee.id,
    label: employee.fullName,
    detail: effects.endEmployment
      ? `Employment ends ${input.case_.effectiveEndDate}`
      : `Scheduled for ${input.case_.effectiveEndDate} (not yet ended)`,
  });

  if (effects.withdrawFutureAssignments) {
    const future = input.assignments.filter(
      (a) => a.orgId === input.orgId && a.employeeId === employee.id && liveAssignment(a) && a.startsAt >= now,
    );
    for (const a of future) {
      items.push({
        category: "shifts",
        id: a.id,
        label: `Withdraw assignment ${a.shiftId}`,
        detail: a.startsAt.slice(0, 16).replace("T", " "),
      });
    }
    if (!future.length) {
      items.push({ category: "shifts", label: "No future live assignments to withdraw" });
    }
  } else {
    items.push({
      category: "shifts",
      label: "Future shifts kept as-is",
      detail: "Disposition: keep_as_is or not applying yet",
    });
  }

  for (const leave of input.pendingLeave ?? []) {
    if (leave.status !== "pending") continue;
    items.push({
      category: "requests",
      id: leave.id,
      label: `Pending leave ${leave.kind}`,
      detail: "Should be resolved or noted before execute",
    });
  }
  for (const xhr of input.pendingExtraHours ?? []) {
    if (xhr.status !== "pending") continue;
    items.push({
      category: "requests",
      id: xhr.id,
      label: "Pending extra-hours request",
    });
  }
  for (const swap of input.pendingSwaps ?? []) {
    if (swap.status !== "requested" && swap.status !== "accepted") continue;
    if (swap.fromEmployeeId !== employee.id && swap.toEmployeeId !== employee.id) continue;
    items.push({
      category: "requests",
      id: swap.id,
      label: `Open swap (${swap.status})`,
    });
  }

  for (const pr of input.draftPayRuns ?? []) {
    if (pr.orgId !== input.orgId) continue;
    if (pr.status !== "draft" && pr.status !== "calculated") continue;
    items.push({
      category: "pay",
      id: pr.id,
      label: `Draft pay period ${pr.periodStartsAt.slice(0, 10)} – ${pr.periodEndsAt.slice(0, 10)}`,
      detail: "Final pay review remains a separate step",
    });
  }
  items.push({
    category: "pay",
    label: "Historical payslips retained",
    detail: "Archive is not deletion",
  });

  if (effects.revokeOrgMembership) {
    items.push({
      category: "access",
      label: "Org membership revoked",
      detail: "Employment-linked access ends with execute",
    });
  } else if (input.case_.retainOrgMembership) {
    items.push({
      category: "access",
      label: "Org membership retained (authorised exception)",
    });
  }
  if (effects.revokeTeamChatEligibility) {
    items.push({
      category: "access",
      label: "Team chat eligibility revoked",
    });
  }

  items.push({
    category: "notifications",
    label: effects.endEmployment ? "Employment-ended notifications" : "Scheduled offboarding recorded",
  });

  const sorted = sortWhatChangesItems(items);
  return {
    kind: "offboarding",
    title: "What changes?",
    summary: effects.endEmployment
      ? `Execute ends employment for ${employee.fullName} and applies access/shift effects.`
      : `Case stays scheduled until ${input.case_.effectiveEndDate}.`,
    items: sorted,
    plannedFingerprint: fingerprintWhatChangesItems(sorted),
    plannedAt: now,
  };
}
