import {
  OFFBOARDING_STEP_KEYS,
  type FutureShiftsDisposition,
  type OffboardingCase,
  type OffboardingCaseStatus,
  type OffboardingStepKey,
} from "@/lib/domain/workforce";

export const OFFBOARDING_STEP_LABELS: Record<OffboardingStepKey, string> = {
  effectiveEndDate: "Effective end date",
  reason: "Reason for ending",
  futureShifts: "Future shifts",
  pendingRequests: "Pending requests",
  outstandingTime: "Outstanding time",
  documents: "Documents & returnables",
  finalPayReview: "Final pay review",
  accessRevocation: "Access revocation",
};

export function emptyOffboardingChecklist(): OffboardingCase["checklist"] {
  const checklist: OffboardingCase["checklist"] = {};
  for (const key of OFFBOARDING_STEP_KEYS) {
    checklist[key] = { done: false };
  }
  return checklist;
}

export function isOffboardingChecklistComplete(case_: Pick<OffboardingCase, "checklist" | "effectiveEndDate" | "reason" | "accessRevocationConfirmed">): boolean {
  if (!case_.effectiveEndDate || !/^\d{4}-\d{2}-\d{2}$/.test(case_.effectiveEndDate)) return false;
  if (!case_.reason) return false;
  if (!case_.accessRevocationConfirmed) return false;
  for (const key of OFFBOARDING_STEP_KEYS) {
    if (!case_.checklist[key]?.done) return false;
  }
  return true;
}

/** Local calendar date YYYY-MM-DD in the given timezone (default Australia/Sydney for AU payroll demos). */
export function todayDateString(at = new Date(), timeZone = "Australia/Sydney"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/**
 * Whether execute should apply termination now.
 * Future effective dates leave the case scheduled without ending employment.
 */
export function shouldApplyOffboardingNow(effectiveEndDate: string, at = new Date(), timeZone = "Australia/Sydney"): boolean {
  return effectiveEndDate.slice(0, 10) <= todayDateString(at, timeZone);
}

export function nextOffboardingStatusAfterExecute(
  current: OffboardingCaseStatus,
  effectiveEndDate: string,
  at = new Date(),
): "scheduled" | "executed" {
  if (current === "cancelled" || current === "executed") return current === "executed" ? "executed" : "scheduled";
  return shouldApplyOffboardingNow(effectiveEndDate, at) ? "executed" : "scheduled";
}

export type OffboardingExecuteEffects = {
  endEmployment: boolean;
  withdrawFutureAssignments: boolean;
  revokeTeamChatEligibility: boolean;
  /** Revoke org_members row unless retainOrgMembership was deliberately authorised. */
  revokeOrgMembership: boolean;
  keepHistoricalPayslips: true;
};

export function planOffboardingExecuteEffects(
  disposition: FutureShiftsDisposition,
  effectiveEndDate: string,
  at = new Date(),
  opts?: { retainOrgMembership?: boolean },
): OffboardingExecuteEffects {
  const apply = shouldApplyOffboardingNow(effectiveEndDate, at);
  return {
    endEmployment: apply,
    withdrawFutureAssignments: apply && disposition === "withdraw_future",
    revokeTeamChatEligibility: apply,
    revokeOrgMembership: apply && !opts?.retainOrgMembership,
    keepHistoricalPayslips: true,
  };
}
