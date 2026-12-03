"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { abnHeldByVerifiedOrganisation, canPublishPublicly, VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { NOTE_MAX, reviewOutcome } from "@/lib/abn/review";
import { canRestoreListing } from "@/lib/admin-portal/view";
import { requirePortalAdmin } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit, notify } from "@/server/services/audit";
import { run, UserFacingError, type ActionResult } from "./result";

const reasonSchema = z.object({
  jobId: z.string().min(1),
  change: z.enum(["pause", "close", "restore"]),
  reason: z.string().trim().min(10, "Add a reason of at least 10 characters.").max(500),
  confirm: z.string().refine((value) => value === "yes", "Confirm the change before saving it."),
});

export async function moderateListing(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await requirePortalAdmin();
    const parsed = reasonSchema.safeParse({
      jobId: form.get("jobId"),
      change: form.get("change"),
      reason: form.get("reason"),
      confirm: form.get("confirm"),
    });
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the moderation form.");
    const state = db();
    const job = state.jobs.find((item) => item.id === parsed.data.jobId);
    if (!job) throw new UserFacingError("That job no longer exists.");
    const org = state.organisations.find((item) => item.id === job.orgId);
    if (!org) throw new UserFacingError("That employer no longer exists.");
    if (job.status === "draft") throw new UserFacingError("Drafts are not public listings.");

    const next = parsed.data.change === "pause" ? "paused" : parsed.data.change === "close" ? "closed" : "open";
    if (parsed.data.change === "pause" && job.status !== "open") throw new UserFacingError("Only an open listing can be paused.");
    if (parsed.data.change === "close" && job.status === "closed") throw new UserFacingError("This listing is already closed.");
    if (parsed.data.change === "restore") {
      const allowed = canRestoreListing(org, job);
      if (!allowed.ok) throw new UserFacingError(allowed.reason);
    }

    const from = job.status;
    job.status = next;
    job.marketplaceVisible = next === "open";
    job.updatedAt = new Date().toISOString();
    audit({
      orgId: org.id,
      actorId: admin.id,
      action: "job.listing_moderated",
      targetType: "job",
      targetId: job.id,
      detail: `${from} → ${next}. ${parsed.data.reason}`,
    });
    commit([job.id]);
    revalidatePath("/admin-portal", "layout");
    return undefined;
  });
}

const reviewSchema = z.object({
  orgId: z.string().min(1),
  decision: z.enum(["verify", "restrict", "pending"]),
  note: z.string().trim().min(10).max(NOTE_MAX),
});

export async function reviewPortalBusiness(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await requirePortalAdmin();
    const parsed = reviewSchema.safeParse({
      orgId: form.get("orgId"),
      decision: form.get("decision"),
      note: form.get("note"),
    });
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Add a review note of at least 10 characters.");
    const state = db();
    const org = state.organisations.find((item) => item.id === parsed.data.orgId);
    if (!org) throw new UserFacingError("That organisation no longer exists.");
    const checkedAbn = org.verification?.checkedAbn;
    const outcome = reviewOutcome(org, { decision: parsed.data.decision, note: parsed.data.note, recordAbn: true }, {
      reviewerId: admin.id,
      now: new Date(),
      checkedAbnHeldByVerifiedOrg: !!checkedAbn && abnHeldByVerifiedOrganisation(state.organisations, checkedAbn, org.id),
    });
    if (!outcome.ok) throw new UserFacingError(outcome.error);
    const from = verificationStatus(org);
    if (outcome.abn) org.abn = outcome.abn;
    org.verification = outcome.verification;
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
      actorId: admin.id,
      action: "organisation.verification_reviewed",
      targetType: "organisation",
      targetId: org.id,
      detail: `${VERIFICATION_LABELS[from].label} → ${VERIFICATION_LABELS[outcome.verification.status].label}. ${parsed.data.note}`,
    });
    const owner = state.members.find((member) => member.orgId === org.id && member.role === "owner");
    if (owner) {
      notify({
        userId: owner.userId,
        kind: "system",
        title: "Business verification was reviewed",
        body: outcome.verification.reason ?? "A Matchbase reviewer recorded a decision.",
        href: "/employer/verification",
      });
    }
    commit(paused);
    revalidatePath("/admin-portal", "layout");
    return undefined;
  });
}

const evidenceSchema = z.object({
  candidateId: z.string().min(1),
  experienceId: z.string().min(1),
  decision: z.enum(["documents_reviewed", "unable_to_verify"]),
  reason: z.string().trim().min(10).max(500),
});

export async function reviewPortalEvidence(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await requirePortalAdmin();
    const parsed = evidenceSchema.safeParse({
      candidateId: form.get("candidateId"),
      experienceId: form.get("experienceId"),
      decision: form.get("decision"),
      reason: form.get("reason"),
    });
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Add a reason of at least 10 characters.");
    const state = db();
    const candidate = state.candidates.find((item) => item.id === parsed.data.candidateId);
    const entry = candidate?.experience.find((item) => item.id === parsed.data.experienceId);
    if (!candidate || !entry?.verification || entry.verification.method !== "evidence" || entry.verification.status !== "pending" || !entry.verification.evidence) {
      throw new UserFacingError("This file is not waiting for review.");
    }
    entry.verification = {
      ...entry.verification,
      status: parsed.data.decision,
      verifiedAt: new Date().toISOString(),
      verifiedByUserId: admin.id,
      tokenHash: undefined,
    };
    entry.source = "evidence_uploaded";
    candidate.profileUpdatedAt = new Date().toISOString();
    audit({
      actorId: admin.id,
      action: parsed.data.decision === "documents_reviewed" ? "employment.documents_reviewed" : "employment.evidence_unable",
      targetType: "candidate",
      targetId: candidate.id,
      detail: `${entry.id}. ${parsed.data.reason}`,
    });
    if (candidate.userId) {
      notify({
        userId: candidate.userId,
        kind: "system",
        title: parsed.data.decision === "documents_reviewed" ? "Employment evidence was reviewed" : "Employment evidence could not be accepted",
        body: parsed.data.decision === "documents_reviewed"
          ? `${entry.title} is marked documents reviewed. That is not an employer confirmation.`
          : `${entry.title} could not be confirmed from the uploaded file.`,
        href: `/candidate/verify/employment/${entry.id}`,
      });
    }
    commit();
    revalidatePath("/admin-portal", "layout");
    return undefined;
  });
}
