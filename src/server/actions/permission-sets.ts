"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { roleForSet } from "@/lib/access/member-access";
import { isFullAccess, normalisePermissions, type Permission } from "@/lib/access/permissions";
import { BUILT_IN_DEFAULTS_VERSION } from "@/lib/access/permission-set-history";
import { permissionFingerprint } from "@/lib/access/permission-set-history";
import {
  applyAccessReviewDecision,
  reconcileBuiltInPermissionSets,
  type AccessReviewDecision,
} from "@/lib/access/reconcile-built-in-sets";
import { builtInSetId, ensureBuiltInSets, previewBuiltInReconciliation } from "@/server/demo/access-backfill";
import { requireSensitive } from "@/server/auth/passcode";
import type { EmployerContext } from "@/server/auth/session";
import {
  deleteLivePermissionSet,
  listAccessReviewItems,
  listOrgPermissionSets,
  loadAccessReviewContext,
  persistAccessReviewResolution,
  persistReconciliation,
  saveLivePermissionSet,
} from "@/server/db/access-review";
import { dataMode } from "@/server/db/mode";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { orgPermissionSets } from "@/server/queries/team";
import { audit } from "@/server/services/audit";
import {
  emitOrgMemberNotifications,
  recordAuditEvent,
  resolveNotificationSource,
} from "@/server/services/notifications";
import { accessReviewSourceKey } from "@/lib/notifications/idempotency";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

export interface PermissionSetInput {
  name: string;
  description: string;
  level: "standard" | "enhanced" | "full";
  permissions: string[];
  assignedJobsOnly: boolean;
}

const SetSchema = z.object({
  name: z.string().trim().min(2, "Give the permission set a name.").max(40),
  description: z.string().trim().max(160),
  level: z.enum(["standard", "enhanced", "full"]),
  permissions: z.array(z.string()).max(50),
  assignedJobsOnly: z.boolean(),
});

function assertCanGrant(ctx: EmployerContext, permissions: string[]) {
  if (ctx.access.isOwner) return;
  if (permissions.includes("billing:manage")) throw new UserFacingError("Only an account owner can create or change a permission set that includes billing.");
  if (permissions.some((p) => !ctx.can(p as Permission))) throw new UserFacingError("You can't grant permissions you don't have yourself.");
}

/** Keeps members' legacy role and authorised representative status in line with their set. */
function syncMembers(setId: string) {
  const state = db();
  const set = state.permissionSets.find((s) => s.id === setId);
  if (!set) return 0;
  const full = isFullAccess(set.permissions);
  const members = state.members.filter((m) => m.permissionSetId === setId && m.role !== "owner");
  for (const m of members) {
    const wasFull = m.role === "admin";
    m.role = roleForSet(set);
    if (full) m.authorisedRepresentative = true;
    else if (wasFull) m.authorisedRepresentative = false;
    if (!set.assignedJobsOnly) m.assignedJobIds = [];
  }
  return members.length;
}

function moveMembersAndInvitations(fromSetId: string, toSetId: string, orgId: string) {
  const state = db();
  const target = state.permissionSets.find((s) => s.id === toSetId && s.orgId === orgId);
  if (!target) throw new UserFacingError("Alternative permission set not found.");
  let moved = 0;
  for (const m of state.members) {
    if (m.orgId !== orgId || m.permissionSetId !== fromSetId || m.role === "owner") continue;
    m.permissionSetId = toSetId;
    m.role = roleForSet(target);
    if (isFullAccess(target.permissions)) m.authorisedRepresentative = true;
    if (!target.assignedJobsOnly) m.assignedJobIds = [];
    moved++;
  }
  for (const inv of state.orgInvitations) {
    if (inv.orgId !== orgId || inv.permissionSetId !== fromSetId || inv.status !== "pending") continue;
    inv.permissionSetId = toSetId;
    moved++;
  }
  return moved;
}

export async function savePermissionSet(id: string | null, input: PermissionSetInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const v = SetSchema.parse(input);
    const permissions = normalisePermissions(v.permissions);
    if (permissions.length === 0) throw new UserFacingError("Choose at least one permission.");
    const live = dataMode() === "supabase";
    const sets = live ? await listOrgPermissionSets(ctx.org.id) : orgPermissionSets(ctx.org.id);
    if (sets.some((s) => s.id !== id && s.name.toLowerCase() === v.name.toLowerCase())) throw new UserFacingError("There's already a permission set with that name.");
    assertCanGrant(ctx, permissions);

    if (id) {
      const set = sets.find((s) => s.id === id);
      if (!set) throw new UserFacingError("Permission set not found.");
      if (set.builtIn === "full_access") throw new UserFacingError("Full access can't be edited. Create a new permission set instead.");
      assertCanGrant(ctx, set.permissions);
      set.name = set.builtIn ? set.name : v.name;
      set.description = v.description;
      set.level = v.level;
      set.permissions = permissions;
      set.assignedJobsOnly = v.assignedJobsOnly;
      if (live) {
        await saveLivePermissionSet(set);
        audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_updated", targetType: "permission_set", targetId: set.id, detail: set.name });
        revalidatePath("/employer", "layout");
        return { id: set.id };
      }
      const affected = syncMembers(set.id);
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_updated", targetType: "permission_set", targetId: set.id, detail: `${set.name} (${affected} member${affected === 1 ? "" : "s"})` });
      commit();
      revalidatePath("/employer", "layout");
      return { id: set.id };
    }

    const set = { id: newId("pset"), orgId: ctx.org.id, name: v.name, description: v.description, level: v.level, permissions, assignedJobsOnly: v.assignedJobsOnly, createdAt: new Date().toISOString() };
    if (live) {
      await saveLivePermissionSet(set);
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_created", targetType: "permission_set", targetId: set.id, detail: set.name });
      revalidatePath("/employer/team", "layout");
      return { id: set.id };
    }
    db().permissionSets.push(set);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_created", targetType: "permission_set", targetId: set.id, detail: set.name });
    commit();
    revalidatePath("/employer/team", "layout");
    return { id: set.id };
  });
}

export async function deletePermissionSet(id: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    if (dataMode() === "supabase") {
      const loaded = await loadAccessReviewContext(ctx.org.id);
      const set = loaded.sets.find((item) => item.id === id);
      if (!set) throw new UserFacingError("Permission set not found.");
      if (set.builtIn) throw new UserFacingError("Built-in permission sets can't be deleted.");
      assertCanGrant(ctx, set.permissions);
      const inUse = loaded.members.filter((member) => member.permissionSetId === id).length + (loaded.invitationCountsBySet[id] ?? 0);
      if (inUse) throw new UserFacingError(`${inUse} ${inUse === 1 ? "person uses" : "people use"} this permission set. Move them to another set first.`);
      await deleteLivePermissionSet(ctx.org.id, id);
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_deleted", targetType: "permission_set", targetId: id, detail: set.name });
      revalidatePath("/employer/team", "layout");
      return undefined;
    }
    const state = db();
    const set = state.permissionSets.find((s) => s.id === id && s.orgId === ctx.org.id);
    if (!set) throw new UserFacingError("Permission set not found.");
    if (set.builtIn) throw new UserFacingError("Built-in permission sets can't be deleted.");
    assertCanGrant(ctx, set.permissions);
    const inUse = state.members.filter((m) => m.permissionSetId === id).length + state.orgInvitations.filter((i) => i.permissionSetId === id && i.status === "pending").length;
    if (inUse) throw new UserFacingError(`${inUse} ${inUse === 1 ? "person uses" : "people use"} this permission set. Move them to another set first.`);
    state.permissionSets = state.permissionSets.filter((s) => s.id !== id);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_deleted", targetType: "permission_set", targetId: id, detail: set.name });
    commit();
    revalidatePath("/employer/team", "layout");
    return undefined;
  });
}

/**
 * Preview built-in set reconciliation for the active org (counts + summary).
 * Does not claim migration complete — pending review items remain explicit.
 */
export async function previewAccessReconciliation(): Promise<
  ActionResult<{ summary: string[]; updated: number; created: number; pendingReviews: number }>
> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    if (dataMode() === "supabase") {
      const [sets, existingReviews] = await Promise.all([
        listOrgPermissionSets(ctx.org.id),
        listAccessReviewItems(ctx.org.id),
      ]);
      const { result } = reconcileBuiltInPermissionSets({
        orgId: ctx.org.id,
        sets,
        existingReviews: existingReviews.filter((r) => r.status === "pending_owner_review"),
        newId,
        builtInSetId,
      });
      return {
        summary: result.summary,
        updated: result.updatedSetIds.length,
        created: result.createdSetIds.length,
        pendingReviews: result.reviewItems.filter((r) => r.status === "pending_owner_review").length,
      };
    }
    const preview = previewBuiltInReconciliation(db(), ctx.org.id);
    return {
      summary: preview.summary,
      updated: preview.updatedSetIds.length,
      created: preview.createdSetIds.length,
      pendingReviews: preview.reviewItems.filter((r) => r.status === "pending_owner_review").length,
    };
  });
}

/** Apply catalog reconciliation for this org (idempotent). */
export async function runAccessReconciliation(): Promise<
  ActionResult<{ summary: string[]; pendingReviews: number }>
> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    if (dataMode() === "supabase") {
      const [sets, existingReviews] = await Promise.all([
        listOrgPermissionSets(ctx.org.id),
        listAccessReviewItems(ctx.org.id),
      ]);
      const { sets: nextSets, result } = reconcileBuiltInPermissionSets({
        orgId: ctx.org.id,
        sets,
        existingReviews: existingReviews.filter((r) => r.status === "pending_owner_review"),
        newId,
        builtInSetId,
      });
      const createdSets = result.createdSetIds
        .map((id) => nextSets.find((s) => s.id === id))
        .filter((s): s is NonNullable<typeof s> => !!s);
      await persistReconciliation({
        orgId: ctx.org.id,
        sets: nextSets,
        pendingReviews: result.reviewItems.filter((r) => r.status === "pending_owner_review"),
        updatedSetIds: result.updatedSetIds,
        createdSets,
      });
      const pending = result.reviewItems.filter((r) => r.status === "pending_owner_review");
      await recordAuditEvent({
        orgId: ctx.org.id,
        actorId: ctx.user.id,
        action: "team.access_reconciled",
        targetType: "organisation",
        targetId: ctx.org.id,
        detail: `v${BUILT_IN_DEFAULTS_VERSION}; updated=${result.updatedSetIds.length}; created=${result.createdSetIds.length}; reviews=${pending.length}`,
        idempotencyKey: `audit:team.access_reconciled:${ctx.org.id}:v${BUILT_IN_DEFAULTS_VERSION}:${result.updatedSetIds.join(",")}:${pending.map((r) => r.id).join(",")}`,
      });
      for (const review of pending) {
        await emitOrgMemberNotifications({
          orgId: ctx.org.id,
          exceptUserId: ctx.user.id,
          requirePermission: "team:manage",
          entry: {
            kind: "system",
            section: "workplace",
            title: `Access review needed: ${review.setName}`,
            body: "Permission set defaults changed — review proposed access (no secret values included).",
            href: "/employer/team/permissions",
            actionRequired: true,
            sourceKey: accessReviewSourceKey(review.id),
            idempotencyKey: `access_review.pending:${review.id}:mgr`,
          },
        });
      }
      revalidatePath("/employer", "layout");
      return {
        summary: result.summary,
        pendingReviews: pending.length,
      };
    }
    const state = db();
    const result = ensureBuiltInSets(state, ctx.org.id);
    for (const m of state.members.filter((x) => x.orgId === ctx.org.id && x.role !== "owner")) {
      syncMembers(m.permissionSetId ?? "");
    }
    const pending = result.reviewItems.filter((r) => r.status === "pending_owner_review");
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "team.access_reconciled",
      targetType: "organisation",
      targetId: ctx.org.id,
      detail: `v${BUILT_IN_DEFAULTS_VERSION}; updated=${result.updatedSetIds.length}; created=${result.createdSetIds.length}; reviews=${pending.length}`,
      idempotencyKey: `audit:team.access_reconciled:${ctx.org.id}:v${BUILT_IN_DEFAULTS_VERSION}:${result.updatedSetIds.join(",")}:${pending.map((r) => r.id).join(",")}`,
    });
    for (const review of pending) {
      await emitOrgMemberNotifications({
        orgId: ctx.org.id,
        exceptUserId: ctx.user.id,
        requirePermission: "team:manage",
        entry: {
          kind: "system",
          section: "workplace",
          title: `Access review needed: ${review.setName}`,
          body: "Permission set defaults changed — review proposed access (no secret values included).",
          href: "/employer/team/permissions",
          actionRequired: true,
          sourceKey: accessReviewSourceKey(review.id),
          idempotencyKey: `access_review.pending:${review.id}:mgr`,
        },
      });
    }
    commit();
    revalidatePath("/employer", "layout");
    return {
      summary: result.summary,
      pendingReviews: pending.length,
    };
  });
}

const resolveSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("accepted_proposed") }),
  z.object({ kind: z.literal("kept_custom"), note: z.string().trim().min(8).max(500) }),
  z.object({
    kind: z.literal("reassigned"),
    alternativeSetId: z.string().min(1),
    note: z.string().trim().min(8).max(500),
  }),
  z.object({ kind: z.literal("dismissed"), note: z.string().trim().min(8).max(500) }),
]);

/**
 * Owner/admin decision on an ambiguous built-in set review item.
 * Rechecks live permissions (stale fingerprint), grant authority, and sole-owner rules.
 */
export async function resolveAccessReviewItem(
  reviewId: string,
  input: z.infer<typeof resolveSchema>,
): Promise<ActionResult<{ moved?: number }>> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const parsed = resolveSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the review decision.");
    const decision = parsed.data as AccessReviewDecision;

    if (dataMode() === "supabase") {
      const ctxData = await loadAccessReviewContext(ctx.org.id);
      const item = ctxData.reviews.find((r) => r.id === reviewId);
      if (!item) throw new UserFacingError("Access review item not found.");
      if (item.status !== "pending_owner_review") throw new UserFacingError("This review is already resolved.");

      const live = ctxData.sets.find((s) => s.id === item.setId);
      if (!live) throw new UserFacingError("Permission set no longer exists.");
      const liveFp = permissionFingerprint(live.permissions);
      const expected = item.expectedFingerprint ?? permissionFingerprint(item.currentPermissions);
      if (liveFp !== expected) {
        throw new UserFacingError(
          "This permission set changed since the review was created. Run reconciliation again and review the updated item.",
        );
      }

      if (decision.kind === "accepted_proposed") {
        assertCanGrant(ctx, item.proposedPermissions);
      } else if (decision.kind === "kept_custom") {
        assertCanGrant(ctx, live.permissions);
      } else if (decision.kind === "reassigned") {
        const alt = ctxData.sets.find((s) => s.id === decision.alternativeSetId);
        if (!alt) throw new UserFacingError("Choose a valid alternative permission set.");
        if (alt.id === item.setId) throw new UserFacingError("Choose a different permission set.");
        assertCanGrant(ctx, alt.permissions);
      }

      const applied = applyAccessReviewDecision(ctxData.sets, item, decision, {
        resolvedBy: ctx.user.id,
      });
      const updatedSet = applied.sets.find((s) => s.id === item.setId);
      try {
        const { moved } = await persistAccessReviewResolution({
          orgId: ctx.org.id,
          item: applied.item,
          updatedSet:
            decision.kind === "accepted_proposed" ||
            decision.kind === "kept_custom" ||
            decision.kind === "dismissed"
              ? updatedSet
              : undefined,
          reassign:
            decision.kind === "reassigned"
              ? { fromSetId: item.setId, toSetId: decision.alternativeSetId }
              : undefined,
        });
        const action =
          decision.kind === "accepted_proposed"
            ? "team.access_review_accepted"
            : decision.kind === "kept_custom"
              ? "team.access_review_kept_custom"
              : decision.kind === "reassigned"
                ? "team.access_review_reassigned"
                : "team.access_review_dismissed";
        await recordAuditEvent({
          orgId: ctx.org.id,
          actorId: ctx.user.id,
          action,
          targetType: "permission_set",
          targetId: item.setId,
          detail: `${item.setName}; note=${applied.item.resolutionNote ?? ""}; moved=${moved}`,
          idempotencyKey: `audit:${action}:${reviewId}`,
        });
        await emitOrgMemberNotifications({
          orgId: ctx.org.id,
          exceptUserId: ctx.user.id,
          requirePermission: "team:manage",
          entry: {
            kind: "system",
            section: "workplace",
            title: `Access review resolved: ${item.setName}`,
            body: `${decision.kind.replace(/_/g, " ")} · no permission values included`,
            href: "/employer/team/permissions",
            sourceKey: accessReviewSourceKey(reviewId),
            idempotencyKey: `access_review.resolved:${reviewId}:mgr`,
          },
        });
        await resolveNotificationSource(accessReviewSourceKey(reviewId));
        revalidatePath("/employer", "layout");
        return { moved: moved || undefined };
      } catch (err) {
        if (err instanceof StorageError && err.code === "conflict") {
          throw new UserFacingError("This review is already resolved.");
        }
        throw err;
      }
    }

    const state = db();
    state.accessReviewItems ??= [];
    const item = state.accessReviewItems.find((r) => r.id === reviewId && r.orgId === ctx.org.id);
    if (!item) throw new UserFacingError("Access review item not found.");
    if (item.status !== "pending_owner_review") throw new UserFacingError("This review is already resolved.");

    const live = state.permissionSets.find((s) => s.id === item.setId && s.orgId === ctx.org.id);
    if (!live) throw new UserFacingError("Permission set no longer exists.");
    const liveFp = permissionFingerprint(live.permissions);
    const expected = item.expectedFingerprint ?? permissionFingerprint(item.currentPermissions);
    if (liveFp !== expected) {
      throw new UserFacingError(
        "This permission set changed since the review was created. Run reconciliation again and review the updated item.",
      );
    }

    if (decision.kind === "accepted_proposed") {
      assertCanGrant(ctx, item.proposedPermissions);
    } else if (decision.kind === "kept_custom") {
      assertCanGrant(ctx, live.permissions);
    } else if (decision.kind === "reassigned") {
      const alt = state.permissionSets.find((s) => s.id === decision.alternativeSetId && s.orgId === ctx.org.id);
      if (!alt) throw new UserFacingError("Choose a valid alternative permission set.");
      if (alt.id === item.setId) throw new UserFacingError("Choose a different permission set.");
      assertCanGrant(ctx, alt.permissions);
    }

    // Idempotent: if already resolved with same decision in a race, succeed quietly after re-read.
    const applied = applyAccessReviewDecision(state.permissionSets, item, decision, {
      resolvedBy: ctx.user.id,
    });
    state.permissionSets = applied.sets;
    Object.assign(item, applied.item);

    let moved = 0;
    if (decision.kind === "reassigned") {
      moved = moveMembersAndInvitations(item.setId, decision.alternativeSetId, ctx.org.id);
      syncMembers(decision.alternativeSetId);
    } else {
      syncMembers(item.setId);
    }

    const action =
      decision.kind === "accepted_proposed"
        ? "team.access_review_accepted"
        : decision.kind === "kept_custom"
          ? "team.access_review_kept_custom"
          : decision.kind === "reassigned"
            ? "team.access_review_reassigned"
            : "team.access_review_dismissed";
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action,
      targetType: "permission_set",
      targetId: item.setId,
      detail: `${item.setName}; note=${item.resolutionNote ?? ""}; moved=${moved}`,
      idempotencyKey: `audit:${action}:${reviewId}`,
    });
    await emitOrgMemberNotifications({
      orgId: ctx.org.id,
      exceptUserId: ctx.user.id,
      requirePermission: "team:manage",
      entry: {
        kind: "system",
        section: "workplace",
        title: `Access review resolved: ${item.setName}`,
        body: `${decision.kind.replace(/_/g, " ")} · no permission values included`,
        href: "/employer/team/permissions",
        sourceKey: accessReviewSourceKey(reviewId),
        idempotencyKey: `access_review.resolved:${reviewId}:mgr`,
      },
    });
    await resolveNotificationSource(accessReviewSourceKey(reviewId));
    commit();
    revalidatePath("/employer", "layout");
    return { moved: moved || undefined };
  });
}
