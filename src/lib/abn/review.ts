import type { Organisation, OrganisationVerification, VerificationStatus } from "@/lib/domain/types";
import { verificationStatus } from "./legitimacy";

/** What a Matchbase reviewer can do. This is the only path to `business_verified`. */
export type ReviewDecision = "verify" | "restrict" | "pending";

export interface ReviewInput {
  decision: ReviewDecision;
  /** What the reviewer checked, or why they restricted the account. Shown to the organisation. */
  note: string;
  /** Store the ABN checked at signup on the organisation (only when it isn't stored yet). */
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
  ctx: { reviewerId: string; now: Date; checkedAbnHeldElsewhere: boolean },
): ReviewOutcome {
  const note = input.note.trim();
  if (note.length < NOTE_MIN) return { ok: false, error: `Add a note of at least ${NOTE_MIN} characters saying what you checked.` };
  if (note.length > NOTE_MAX) return { ok: false, error: `Keep the note under ${NOTE_MAX} characters.` };

  const target = REVIEW_TARGET[input.decision];
  if (verificationStatus(org) === target) return { ok: false, error: "The business is already in that state." };

  const checkedAbn = org.verification?.checkedAbn;
  let abn: string | undefined;
  if (input.recordAbn) {
    if (input.decision !== "verify") return { ok: false, error: "Only record the ABN when verifying the business." };
    if (org.abn) return { ok: false, error: "This organisation already has an ABN on file." };
    if (!checkedAbn) return { ok: false, error: "There's no ABN from signup to record." };
    if (ctx.checkedAbnHeldElsewhere) return { ok: false, error: "That ABN belongs to another organisation. Resolve that one first." };
    abn = checkedAbn;
  }

  const previous = org.verification;
  return {
    ok: true,
    abn,
    verification: {
      status: target,
      source: "manual",
      checkedAt: ctx.now.toISOString(),
      reason: note,
      reviewedBy: ctx.reviewerId,
      checkedAbn: previous?.checkedAbn,
      confirmedName: previous?.confirmedName,
      matchKind: previous?.matchKind,
      abr: previous?.abr,
    },
  };
}
