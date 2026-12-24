"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canActAsVerifiedOrganisation, PUBLISH_BLOCKED_MESSAGE } from "@/lib/abn/legitimacy";
import { assertJobAccess, requireEmployer, type EmployerContext } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { isDiscoverableBy } from "@/server/queries/marketplace";
import { audit, notify } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

const INVITES_PER_DAY = 40;

function requireMarketplace(ctx: EmployerContext) {
  if (!ctx.hasFeature("marketplace_discovery")) throw new UserFacingError("Talent marketplace discovery is included from the Business plan.");
}

function demoSideEffect(fn: () => void) {
  if (dataMode() === "demo") fn();
}

async function discoverableCandidate(ctx: EmployerContext, candidateId: string) {
  const hiring = getHiringRepo();
  const c = await hiring.getCandidate(candidateId);
  // Same message whether the profile doesn't exist or isn't visible, so visibility can't be probed.
  if (!c || !isDiscoverableBy(c, ctx.org.id)) throw new UserFacingError("This profile is no longer available.");
  return c;
}

export async function inviteCandidate(candidateId: string, jobId: string, message: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("marketplace:invite");
    requireMarketplace(ctx);
    if (ctx.org.suspendedAt) throw new UserFacingError("This employer account is suspended.");
    if (!canActAsVerifiedOrganisation(ctx.org)) throw new UserFacingError(PUBLISH_BLOCKED_MESSAGE);
    const hiring = getHiringRepo();
    const c = await discoverableCandidate(ctx, candidateId);
    if (!jobId?.trim()) throw new UserFacingError("Choose a job to invite this candidate to.");
    const job = assertJobAccess(ctx, (await hiring.getJob(ctx.org.id, jobId)) ?? undefined);
    if (job.status !== "open") throw new UserFacingError("Choose an open job to invite this candidate to.");
    const text = z.string().trim().min(20, "Write a short personal message (at least 20 characters).").max(1000).parse(message);

    const pending = (await hiring.listInvitations({ orgId: ctx.org.id })).find(
      (i) => i.candidateId === c.id && i.jobId === job.id && i.status === "pending",
    );
    if (pending) throw new UserFacingError("You've already invited this candidate to this job.");

    const existingApps = await hiring.listApplications(ctx.org.id, { jobId: job.id, candidateId: c.id });
    if (existingApps.length) throw new UserFacingError("This candidate has already applied to this job.");
    if (!rateLimit(`invite:${ctx.org.id}`, INVITES_PER_DAY, 86_400_000).ok) {
      throw new UserFacingError(`Your organisation can send up to ${INVITES_PER_DAY} invitations a day.`);
    }

    const invitation = {
      id: newId("inv"),
      orgId: ctx.org.id,
      jobId: job.id,
      candidateId: c.id,
      message: text,
      status: "pending" as const,
      sentBy: ctx.user.id,
      sentAt: new Date().toISOString(),
    };
    const inserted = await hiring.insertInvitation(invitation);
    if (!inserted.created) {
      if (inserted.invitation.status === "pending") {
        throw new UserFacingError("You've already invited this candidate to this job.");
      }
      // Non-pending prior invite for same job+candidate — update to pending with new message.
      await hiring.upsertInvitation({ ...inserted.invitation, message: text, status: "pending", sentBy: ctx.user.id, sentAt: invitation.sentAt });
    }

    demoSideEffect(() => {
      if (c.userId && c.notificationPrefs.invitations) {
        notify({ userId: c.userId, kind: "invitation", title: `${ctx.org.name} invited you to apply`, body: job.title, href: "/candidate/invitations" });
      }
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "marketplace.invited", targetType: "candidate", targetId: c.id, detail: job.title });
    });
    revalidatePath("/employer/talent-pool");
    return undefined;
  });
}

export async function addToTalentPool(candidateId: string, poolId: string | null, newName?: string): Promise<ActionResult<{ poolId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("marketplace:search");
    requireMarketplace(ctx);
    const c = await discoverableCandidate(ctx, candidateId);
    const hiring = getHiringRepo();
    let pool = poolId ? await hiring.getTalentPool(ctx.org.id, poolId) : null;
    if (poolId && !pool) throw new UserFacingError("Talent pool not found.");
    if (!pool) {
      const name = z
        .string()
        .trim()
        .min(2, "Name the talent pool.")
        .max(60)
        .parse(newName ?? "");
      pool = {
        id: newId("tp"),
        orgId: ctx.org.id,
        name,
        description: "",
        candidateIds: [],
        createdBy: ctx.user.id,
        createdAt: new Date().toISOString(),
      };
    }
    if (!pool.candidateIds.includes(c.id)) pool.candidateIds = [...pool.candidateIds, c.id];
    await hiring.upsertTalentPool(pool);
    revalidatePath("/employer/talent-pool");
    return { poolId: pool.id };
  });
}

export async function removeFromTalentPool(candidateId: string, poolId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("marketplace:search");
    const hiring = getHiringRepo();
    const pool = await hiring.getTalentPool(ctx.org.id, poolId);
    if (!pool) throw new UserFacingError("Talent pool not found.");
    pool.candidateIds = pool.candidateIds.filter((id) => id !== candidateId);
    await hiring.upsertTalentPool(pool);
    revalidatePath("/employer/talent-pool");
    return undefined;
  });
}

/** Invite everyone in a saved pool who is still open to offers to one job. Skips anyone already invited or who has applied. */
export async function invitePoolToJob(poolId: string, jobId: string, message: string): Promise<ActionResult<{ invited: number; skipped: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("marketplace:invite");
    const pools = dataMode() === "demo" ? db().talentPools : await getHiringRepo().listTalentPools(ctx.org.id);
    const pool = pools.find((p) => p.id === poolId && p.orgId === ctx.org.id);
    if (!pool) throw new UserFacingError("Pool not found.");
    let invited = 0;
    let skipped = 0;
    for (const candidateId of pool.candidateIds.slice(0, 500)) {
      const res = await inviteCandidate(candidateId, jobId, message);
      if (res.ok) invited++;
      else skipped++;
    }
    return { invited, skipped };
  });
}
