import type { PermissionSet } from "@/lib/domain/types";
import {
  BUILT_IN_SETS,
  normalisePermissions,
  type BuiltInSetKey,
  type Permission,
} from "./permissions";
import {
  BUILT_IN_DEFAULTS_VERSION,
  fingerprintsEqual,
  permissionFingerprint,
  HISTORICAL_BUILT_IN_PERMISSIONS_V1,
  HISTORICAL_WORKPLACE_MANAGER_WITH_REQUESTS,
} from "./permission-set-history";

export function permissionDiff(current: readonly string[], proposed: readonly string[]): {
  added: Permission[];
  removed: Permission[];
} {
  const cur = new Set(normalisePermissions(current));
  const prop = new Set(normalisePermissions(proposed));
  const added = [...prop].filter((p) => !cur.has(p));
  const removed = [...cur].filter((p) => !prop.has(p));
  return { added, removed };
}

const SENSITIVE: Permission[] = [
  "billing:manage",
  "team:manage",
  "employees:manage_access",
  "employees:offboard",
  "payroll:approve",
  "payroll:export_aba",
  "payroll:manage_data",
  "applications:move_sensitive",
];

export function sensitivePermissionDiff(current: readonly string[], proposed: readonly string[]) {
  const { added, removed } = permissionDiff(current, proposed);
  return {
    addedSensitive: added.filter((p) => SENSITIVE.includes(p)),
    removedSensitive: removed.filter((p) => SENSITIVE.includes(p)),
    added,
    removed,
  };
}

export type AccessReviewStatus =
  | "pending_owner_review"
  | "accepted_proposed"
  | "kept_custom"
  | "reassigned"
  | "dismissed";

export type AccessReviewItem = {
  id: string;
  orgId: string;
  setId: string;
  setName: string;
  builtIn: BuiltInSetKey;
  status: AccessReviewStatus;
  currentPermissions: Permission[];
  proposedPermissions: Permission[];
  currentAssignedJobsOnly: boolean;
  proposedAssignedJobsOnly: boolean;
  reason: string;
  createdAt: string;
  resolvedAt?: string;
  /** Reviewer user id when resolved. */
  resolvedBy?: string;
  /** Required free-text when keeping custom, reassigning, or dismissing. */
  resolutionNote?: string;
  /** When reassigned: members/invitations moved to this set id. */
  alternativeSetId?: string;
  /**
   * Fingerprint of permissions at review creation — resolve fails if the live
   * set no longer matches (stale review).
   */
  expectedFingerprint?: string;
};

export type ReconcileResult = {
  updatedSetIds: string[];
  createdSetIds: string[];
  reviewItems: AccessReviewItem[];
  alreadyCurrent: string[];
  /** Human-readable preview lines for owners. */
  summary: string[];
};

function isHistoricalUntouched(
  key: BuiltInSetKey,
  permissions: readonly string[],
  assignedJobsOnly: boolean,
): boolean {
  if (key === "payroll_operator" || key === "payroll_approver" || key === "payroll_desk") {
    return false;
  }
  const hist = HISTORICAL_BUILT_IN_PERMISSIONS_V1[key as keyof typeof HISTORICAL_BUILT_IN_PERMISSIONS_V1];
  if (!hist) return false;
  if (hist.assignedJobsOnly !== assignedJobsOnly) return false;
  if (fingerprintsEqual(permissions, hist.permissions)) return true;
  if (
    key === "workplace_manager" &&
    fingerprintsEqual(permissions, HISTORICAL_WORKPLACE_MANAGER_WITH_REQUESTS)
  ) {
    return true;
  }
  return false;
}

export type ReconcileOpts = {
  orgId: string;
  sets: PermissionSet[];
  /** Existing pending review items for this org (dedupe). */
  existingReviews?: AccessReviewItem[];
  now?: string;
  newId: (prefix: string) => string;
  /** Stable built-in set id factory. */
  builtInSetId: (orgId: string, key: BuiltInSetKey) => string;
};

/**
 * Idempotent reconciliation of built-in permission sets to catalog version
 * {@link BUILT_IN_DEFAULTS_VERSION}.
 *
 * - Untouched historical defaults → update to current catalog.
 * - Already on current catalog → stamp defaultsVersion, no permission change.
 * - Built-in with neither fingerprint → owner review item (never silent).
 * - Custom sets (no builtIn) → untouched.
 * - Missing built-in keys → create.
 */
export function reconcileBuiltInPermissionSets(opts: ReconcileOpts): {
  sets: PermissionSet[];
  result: ReconcileResult;
} {
  const now = opts.now ?? new Date().toISOString();
  const sets = opts.sets.map((s) => ({ ...s, permissions: [...s.permissions] }));
  const updatedSetIds: string[] = [];
  const createdSetIds: string[] = [];
  const alreadyCurrent: string[] = [];
  const reviewItems: AccessReviewItem[] = [...(opts.existingReviews ?? [])];
  const summary: string[] = [];

  const pendingFor = (setId: string) =>
    reviewItems.find((r) => r.setId === setId && r.status === "pending_owner_review");

  for (const key of Object.keys(BUILT_IN_SETS) as BuiltInSetKey[]) {
    const def = BUILT_IN_SETS[key];
    const id = opts.builtInSetId(opts.orgId, key);
    let set = sets.find((s) => s.id === id || (s.orgId === opts.orgId && s.builtIn === key));

    if (!set) {
      set = {
        id,
        orgId: opts.orgId,
        name: def.name,
        description: def.description,
        level: def.level,
        permissions: [...def.permissions],
        assignedJobsOnly: def.assignedJobsOnly,
        builtIn: key,
        defaultsVersion: BUILT_IN_DEFAULTS_VERSION,
        createdAt: now,
      };
      sets.push(set);
      createdSetIds.push(id);
      summary.push(`Created built-in “${def.name}” (${key}).`);
      continue;
    }

    // Ensure builtIn + stable id
    set.builtIn = key;
    if (set.id !== id && !sets.some((s) => s.id === id)) {
      // Keep existing id if members reference it; do not rename.
    }

    const current = normalisePermissions(set.permissions);
    const proposed = normalisePermissions(def.permissions);
    const onCurrent =
      fingerprintsEqual(current, proposed) && set.assignedJobsOnly === def.assignedJobsOnly;

    if (onCurrent) {
      if (set.defaultsVersion !== BUILT_IN_DEFAULTS_VERSION) {
        set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
        set.description = def.description;
        updatedSetIds.push(set.id);
        summary.push(`Stamped “${set.name}” as catalog v${BUILT_IN_DEFAULTS_VERSION} (permissions already current).`);
      } else {
        alreadyCurrent.push(set.id);
      }
      continue;
    }

    if ((set.defaultsVersion ?? 0) >= BUILT_IN_DEFAULTS_VERSION) {
      // Marked current version but permissions diverge → treat as deliberate customisation.
      if (!pendingFor(set.id)) {
        const item: AccessReviewItem = {
          id: opts.newId("arev"),
          orgId: opts.orgId,
          setId: set.id,
          setName: set.name,
          builtIn: key,
          status: "pending_owner_review",
          currentPermissions: current,
          proposedPermissions: proposed,
          currentAssignedJobsOnly: set.assignedJobsOnly,
          proposedAssignedJobsOnly: def.assignedJobsOnly,
          expectedFingerprint: permissionFingerprint(current),
          reason:
            "Built-in set marked migrated but permissions differ from catalog — likely deliberate customisation. Owner must accept proposed defaults or keep custom.",
          createdAt: now,
        };
        reviewItems.push(item);
        summary.push(`Queued owner review for customised “${set.name}”.`);
      }
      continue;
    }

    if (isHistoricalUntouched(key, current, set.assignedJobsOnly)) {
      set.permissions = [...def.permissions];
      set.assignedJobsOnly = def.assignedJobsOnly;
      set.description = def.description;
      set.name = def.name;
      set.level = def.level;
      set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
      updatedSetIds.push(set.id);
      summary.push(
        `Updated untouched built-in “${def.name}” to catalog v${BUILT_IN_DEFAULTS_VERSION} (removed unintended powers).`,
      );
      continue;
    }

    // Ambiguous: built-in identifier but neither historical nor current fingerprint.
    if (!pendingFor(set.id)) {
      const item: AccessReviewItem = {
        id: opts.newId("arev"),
        orgId: opts.orgId,
        setId: set.id,
        setName: set.name,
        builtIn: key,
        status: "pending_owner_review",
        currentPermissions: current,
        proposedPermissions: proposed,
        currentAssignedJobsOnly: set.assignedJobsOnly,
        proposedAssignedJobsOnly: def.assignedJobsOnly,
        expectedFingerprint: permissionFingerprint(current),
        reason:
          "Built-in set does not match known historical or current defaults. Not auto-migrated — owner must review.",
        createdAt: now,
      };
      reviewItems.push(item);
      summary.push(`Queued owner review for ambiguous “${set.name}” (not claimed migrated).`);
    }
  }

  return {
    sets,
    result: { updatedSetIds, createdSetIds, reviewItems, alreadyCurrent, summary },
  };
}

export type AccessReviewDecision =
  | { kind: "accepted_proposed" }
  | { kind: "kept_custom"; note: string }
  | { kind: "reassigned"; alternativeSetId: string; note: string }
  | { kind: "dismissed"; note: string };

/**
 * Apply an owner decision on a review item.
 * Callers must re-check live set fingerprint against `expectedFingerprint` first.
 */
export function applyAccessReviewDecision(
  sets: PermissionSet[],
  item: AccessReviewItem,
  decision: AccessReviewDecision,
  opts: { now?: string; resolvedBy?: string } = {},
): { sets: PermissionSet[]; item: AccessReviewItem; reassignMemberFromSetId?: string } {
  const now = opts.now ?? new Date().toISOString();
  const nextSets = sets.map((s) => ({ ...s, permissions: [...s.permissions] }));
  const set = nextSets.find((s) => s.id === item.setId);
  const nextItem: AccessReviewItem = {
    ...item,
    status:
      decision.kind === "accepted_proposed"
        ? "accepted_proposed"
        : decision.kind === "kept_custom"
          ? "kept_custom"
          : decision.kind === "reassigned"
            ? "reassigned"
            : "dismissed",
    resolvedAt: now,
    resolvedBy: opts.resolvedBy,
    resolutionNote: "note" in decision ? decision.note : undefined,
    alternativeSetId: decision.kind === "reassigned" ? decision.alternativeSetId : undefined,
  };
  if (decision.kind === "accepted_proposed" && set) {
    set.permissions = [...item.proposedPermissions];
    set.assignedJobsOnly = item.proposedAssignedJobsOnly;
    set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
    const def = BUILT_IN_SETS[item.builtIn];
    if (def) {
      set.name = def.name;
      set.description = def.description;
      set.level = def.level;
    }
  } else if (decision.kind === "kept_custom" && set) {
    set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
  } else if (decision.kind === "dismissed" && set) {
    set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
  }
  return {
    sets: nextSets,
    item: nextItem,
    reassignMemberFromSetId: decision.kind === "reassigned" ? item.setId : undefined,
  };
}
