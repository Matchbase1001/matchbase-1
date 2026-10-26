"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { abnHeldByVerifiedOrganisation, canPublishPublicly, VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { NOTE_MAX, reviewOutcome } from "@/lib/abn/review";
import { AuthorizationError, getSessionUser } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit, notify } from "@/server/services/audit";
import { run, UserFacingError, type ActionResult } from "./result";

const reviewSchema = z.object({
  decision: z.enum(["verify", "restrict", "pending"]),
  note: z.string().max(NOTE_MAX + 100),
  recordAbn: z.boolean().optional(),
});

const OWNER_MESSAGE = {
  business_verified: {
    title: "Your organisation is verified",
    body: "Matchbase verified your business and authority to represent it. You can publish jobs and contact candidates.",
  },
  restricted: { title: "Publishing is paused", body: "Matchbase couldn't confirm your business details, so publishing is paused. See Settings for the reason." },
  pending_review: { title: "Your business details are under review", body: "Matchbase is reviewing your authority to represent this business. You can save drafts in the meantime." },
} as const;

/**
 * A platform admin's decision on an organisation's business details. Moving to
 * a state that can't publish pauses the organisation's open jobs.
 */
export async function reviewBusiness(orgId: string, input: z.input<typeof reviewSchema>): Promise<ActionResult<{ pausedJobs: number }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (session?.user.platformRole !== "platform_admin") throw new AuthorizationError("Only Matchbase platform admins can review businesses.");
    const v = reviewSchema.parse(input);
    const state = db();
    const org = state.organisations.find((o) => o.id === orgId);
    if (!org) throw new UserFacingError("That organisation no longer exists.");

    const checkedAbn = org.verification?.checkedAbn;
    const outcome = reviewOutcome(org, v, {
      reviewerId: session.user.id,
      now: new Date(),
      checkedAbnHeldByVerifiedOrg: !!checkedAbn && abnHeldByVerifiedOrganisation(state.organisations, checkedAbn, org.id),
    });
    if (!outcome.ok) throw new UserFacingError(outcome.error);

    const from = verificationStatus(org);
    if (outcome.abn) org.abn = outcome.abn;
    org.verification = outcome.verification;
    const to = outcome.verification.status;

    // Close competing pending claims when this org becomes the canonical verified entity.
    if (to === "business_verified" && (org.abn || checkedAbn)) {
      const canonicalAbn = org.abn ?? checkedAbn!;
      state.organisationClaims ??= [];
      for (const claim of state.organisationClaims) {
        if (claim.checkedAbn !== canonicalAbn || claim.status !== "pending") continue;
        if (claim.workspaceOrgId === org.id) {
          claim.status = "approved";
          claim.verifiedOrgId = org.id;
          claim.reviewedBy = session.user.id;
          claim.reviewedAt = outcome.verification.checkedAt;
          claim.updatedAt = outcome.verification.checkedAt;
        } else {
          claim.status = "rejected";
          claim.reason = "Another organisation completed verification for this ABN.";
          claim.reviewedBy = session.user.id;
          claim.reviewedAt = outcome.verification.checkedAt;
          claim.updatedAt = outcome.verification.checkedAt;
        }
      }
    }

    const paused: string[] = [];
    if (!canPublishPublicly(org)) {
      for (const job of state.jobs) {
        if (job.orgId === org.id && job.status === "open") {
          job.status = "paused";
          job.marketplaceVisible = false;
          job.updatedAt = outcome.verification.checkedAt;
          paused.push(job.id);
        }
      }
    }

    audit({
      orgId: org.id,
      actorId: session.user.id,
      action: "organisation.verification_reviewed",
      targetType: "organisation",
      targetId: org.id,
      detail: `${VERIFICATION_LABELS[from].label} → ${VERIFICATION_LABELS[to].label}${outcome.abn ? "; ABN recorded" : ""}${paused.length ? `; ${paused.length} open jobs paused` : ""}`,
    });
    const message = OWNER_MESSAGE[to as keyof typeof OWNER_MESSAGE];
    if (message) {
      for (const m of state.members.filter((m) => m.orgId === org.id && m.role === "owner")) {
        notify({ userId: m.userId, kind: "system", title: message.title, body: message.body, href: "/employer/settings#business" });
      }
    }
    commit(paused);
    revalidatePath("/admin", "layout");
    revalidatePath("/employer", "layout");
    if (paused.length) revalidatePath("/candidate/jobs");
    return { pausedJobs: paused.length };
  });
}
