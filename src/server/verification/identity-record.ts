import "server-only";
import { identityOutcome } from "@/lib/profile/identity-outcome";
import type { Candidate } from "@/lib/domain/types";
import type { IdentityDocumentKind, ProviderCheckResult } from "@/server/verification/providers";
import { audit, notify } from "@/server/services/audit";
import { dataMode } from "@/server/db/mode";
import { commit } from "@/server/demo/store";
import { revalidatePath } from "next/cache";

export function applyIdentityResult(candidate: Candidate, providerId: string, result: ProviderCheckResult) {
  if (result.status === "passed" && result.providerRef && candidate.identityVerification?.providerRef && candidate.identityVerification.providerRef !== result.providerRef) {
    return;
  }
  const outcome = identityOutcome(providerId, result.status === "passed" ? result : result.status === "failed" ? result : result.status === "pending" ? { status: "pending" } : { status: "unavailable", reason: result.reason });
  const now = new Date().toISOString();
  const previous = candidate.identityVerification;
  candidate.identityVerification = {
    status: outcome.status,
    country: previous?.country,
    documentKind: previous?.documentKind,
    providerId: outcome.awardBadge ? providerId : providerId === "manual_review" ? undefined : providerId,
    providerRef: result.status === "unavailable" ? previous?.providerRef : result.providerRef ?? previous?.providerRef,
    consentAt: previous?.consentAt,
    verifiedAt: outcome.awardBadge ? now : undefined,
    note: outcome.note,
    paidAt: previous?.paidAt,
    stripeCheckoutSessionId: previous?.stripeCheckoutSessionId,
    stripePaymentIntentId: previous?.stripePaymentIntentId,
    updatedAt: now,
  };
  candidate.profileUpdatedAt = now;
  audit({
    actorId: candidate.userId ?? candidate.id,
    action: outcome.awardBadge ? "identity.verified" : "identity.updated",
    targetType: "candidate",
    targetId: candidate.id,
    detail: outcome.status,
  });
  if (candidate.userId && (outcome.status === "verified" || outcome.status === "unsuccessful")) {
    notify({
      userId: candidate.userId,
      kind: "system",
      title: outcome.status === "verified" ? "Your identity has been verified" : "Identity verification was not completed",
      body: outcome.note,
      href: "/candidate/verify/identity",
    });
  }
  if (dataMode() !== "supabase") commit();
  revalidatePath("/candidate", "layout");
  revalidatePath("/employer/candidates", "layout");
}

export function saveIdentityDraft(
  candidate: Candidate,
  input: { country?: string; documentKind?: IdentityDocumentKind; consent?: boolean },
) {
  if (candidate.identityVerification?.status === "verified") return;
  const now = new Date().toISOString();
  candidate.identityVerification = {
    status: candidate.identityVerification?.status === "processing" ? "processing" : "draft",
    country: input.country ?? candidate.identityVerification?.country,
    documentKind: input.documentKind ?? candidate.identityVerification?.documentKind,
    providerId: candidate.identityVerification?.providerId,
    providerRef: candidate.identityVerification?.providerRef,
    consentAt: input.consent ? now : candidate.identityVerification?.consentAt,
    verifiedAt: undefined,
    note: candidate.identityVerification?.note,
    paidAt: candidate.identityVerification?.paidAt,
    stripeCheckoutSessionId: candidate.identityVerification?.stripeCheckoutSessionId,
    stripePaymentIntentId: candidate.identityVerification?.stripePaymentIntentId,
    updatedAt: now,
  };
  candidate.profileUpdatedAt = now;
  if (dataMode() !== "supabase") commit();
  revalidatePath("/candidate/verify/identity");
}
