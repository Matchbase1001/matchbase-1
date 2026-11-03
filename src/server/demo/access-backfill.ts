import "server-only";
import { builtInKeyForRole, roleForSet } from "@/lib/access/member-access";
import { BUILT_IN_SETS, isFullAccess, type BuiltInSetKey } from "@/lib/access/permissions";
import { BUILT_IN_DEFAULTS_VERSION } from "@/lib/access/permission-set-history";
import { reconcileBuiltInPermissionSets } from "@/lib/access/reconcile-built-in-sets";
import type { PermissionSet } from "@/lib/domain/types";
import { hashPassword } from "@/server/auth/password";
import { newId } from "@/server/util/ids";
import type { DemoState } from "./state";

export interface DemoMemberProfile {
  passcode: string;
  phone: string;
  legalName: string;
}

export function builtInSetId(orgId: string, key: BuiltInSetKey) {
  return `pset_${orgId}_${key}`;
}

/**
 * Ensure every built-in catalog key exists for the org, then reconcile untouched
 * historical defaults to the current catalog. Deliberate customisations become
 * owner-review items — never silently overwritten.
 */
export function ensureBuiltInSets(state: DemoState, orgId: string, now = new Date().toISOString()) {
  state.accessReviewItems ??= [];
  const { sets, result } = reconcileBuiltInPermissionSets({
    orgId,
    sets: state.permissionSets.filter((s) => s.orgId === orgId),
    existingReviews: state.accessReviewItems.filter((r) => r.orgId === orgId),
    now,
    newId,
    builtInSetId,
  });
  // Replace this org's sets with reconciled list; keep other orgs intact.
  state.permissionSets = [...state.permissionSets.filter((s) => s.orgId !== orgId), ...sets];
  // Merge review items: keep other orgs + non-pending duplicates for this org.
  const otherReviews = state.accessReviewItems.filter((r) => r.orgId !== orgId);
  const keptResolved = state.accessReviewItems.filter(
    (r) => r.orgId === orgId && r.status !== "pending_owner_review",
  );
  const pendingIds = new Set(result.reviewItems.filter((r) => r.status === "pending_owner_review").map((r) => r.setId));
  state.accessReviewItems = [
    ...otherReviews,
    ...keptResolved.filter((r) => !pendingIds.has(r.setId) || r.status !== "pending_owner_review"),
    ...result.reviewItems.filter((r) => r.status === "pending_owner_review"),
  ];
  // Stamp new sets created with current version.
  for (const id of result.createdSetIds) {
    const set = state.permissionSets.find((s) => s.id === id);
    if (set) set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
  }
  return result;
}

/**
 * Brings data saved before permission sets existed up to date without
 * reseeding: built-in sets per organisation (reconciled), each member on the
 * set matching their old role, all locations, and Full access members as
 * authorised representatives.
 */
export function ensureAccessModel(state: DemoState, demoProfiles: Record<string, DemoMemberProfile> = {}): DemoState {
  state.permissionSets ??= [];
  state.accessReviewItems ??= [];
  const now = new Date().toISOString();
  for (const org of state.organisations) ensureBuiltInSets(state, org.id, now);
  for (const m of state.members) {
    if (m.role !== "owner" && !m.permissionSetId) {
      m.permissionSetId = builtInSetId(m.orgId, builtInKeyForRole(m.role)!);
    }
    if (m.role !== "owner") {
      const set = state.permissionSets.find((s) => s.id === m.permissionSetId);
      if (set) {
        m.role = roleForSet(set);
        if (isFullAccess(set.permissions)) m.authorisedRepresentative = true;
      }
    } else {
      m.authorisedRepresentative = true;
    }
    m.locations ??= "all";
    m.authorisedRepresentative ??= false;
    const user = state.users.find((u) => u.id === m.userId);
    const profile = user?.isDemo ? demoProfiles[m.userId] : undefined;
    if (profile) {
      m.phone ??= profile.phone;
      m.legalName ??= profile.legalName;
      if (!m.passcodeHash) {
        m.passcodeHash = hashPassword(profile.passcode);
        m.passcodeUpdatedAt = now;
      }
    }
  }
  for (const inv of state.orgInvitations) {
    if (inv.role !== "owner" && !inv.permissionSetId) {
      inv.permissionSetId = builtInSetId(inv.orgId, builtInKeyForRole(inv.role)!);
    }
    // Pending invitations keep pointing at the (now reconciled) set id — effective
    // access is whatever that set currently grants after reconciliation.
    inv.locations ??= "all";
  }
  return state;
}

/** Preview-only reconciliation for an org (does not mutate). */
export function previewBuiltInReconciliation(state: DemoState, orgId: string) {
  return reconcileBuiltInPermissionSets({
    orgId,
    sets: (state.permissionSets ?? []).filter((s) => s.orgId === orgId).map((s) => ({ ...s, permissions: [...s.permissions] })),
    existingReviews: (state.accessReviewItems ?? []).filter((r) => r.orgId === orgId),
    newId,
    builtInSetId,
  }).result;
}

export type { PermissionSet };
