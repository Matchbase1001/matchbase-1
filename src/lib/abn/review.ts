import type { Organisation, OrganisationVerification, VerificationStatus } from "@/lib/domain/types";
import { verificationStatus } from "./legitimacy";

/** What a Matchbase reviewer can do. This is the only path to `business_verified` in the demo. */
export type ReviewDecision = "verify" | "restrict" | "pending";

export interface ReviewInput {
  decision: ReviewDecision;
  /** What the reviewer checked, or why they restricted the account. Shown to the organisation. */
  note: string;
  /**
   * When verifying, always attempt to record the checked ABN as the canonical
   * organisation ABN unless another verified org already holds it.
   */
  recordAbn?: boolean;
}

export const REVIEW_TARGET: Record<ReviewDecision, VerificationStatus> = {
  verify: "business_verified",
  restrict: "restricted",
  pending: "pending_review",
};

export const NOTE_MIN = 10;
export const NOTE_MAX = 500;

export type ReviewOutcome = { ok: true; abn?: string; verification: OrganisationVerification } | { ok: false; error: string };

export function reviewOutcome(
  org: Pick<Organisation, "abn" | "verification">,
  input: ReviewInput,
  ctx: { reviewerId: string; now: Date; checkedAbnHeldByVerifiedOrg: boolean },
): ReviewOutcome {
  const note = input.note.trim();
  if (note.length < NOTE_MIN) return { ok: false, error: `Add a note of at least ${NOTE_MIN} characters saying what you checked.` };
  if (note.length > NOTE_MAX) return { ok: false, error: `Keep the note under ${NOTE_MAX} characters.` };

  const target = REVIEW_TARGET[input.decision];
  if (verificationStatus(org) === target) return { ok: false, error: "The business is already in that state." };

  const checkedAbn = org.verification?.checkedAbn;
  let abnToAssign: string | undefined;
  const shouldRecordAbn = input.decision === "verify" && input.recordAbn !== false;
  if (shouldRecordAbn) {
    if (!org.abn) {
      if (!checkedAbn) return { ok: false, error: "There's no ABN from signup to record. Verify only after an ABR check." };
      if (ctx.checkedAbnHeldByVerifiedOrg) {
        return { ok: false, error: "That ABN already belongs to a verified organisation. Do not create a duplicate." };
      }
      abnToAssign = checkedAbn;
    }
  }

  const previous = org.verification;
  const nowIso = ctx.now.toISOString();
  return {
    ok: true,
    abn: abnToAssign,
    verification: {
      status: target,
      source: "manual",
      checkedAt: nowIso,
      reason: note,
      reviewedBy: ctx.reviewerId,
      checkedAbn: previous?.checkedAbn,
      confirmedName: previous?.confirmedName,
      matchKind: previous?.matchKind,
      abr: previous?.abr,
      application: previous?.application,
      submissions: previous?.submissions,
      domainEmail: previous?.domainEmail,
      domainEmailVerifiedAt: previous?.domainEmailVerifiedAt,
      identityCheck:
        target === "business_verified"
          ? { status: "passed", updatedAt: nowIso, note: "Passed via Matchbase staff review" }
          : previous?.identityCheck ?? { status: "not_started" },
      authorityCheck:
        target === "business_verified"
          ? { status: "passed", method: "staff_review", updatedAt: nowIso, note }
          : target === "pending_review"
            ? { status: "manual_review", updatedAt: nowIso, note }
            : { status: "failed", updatedAt: nowIso, note },
    },
  };
}
