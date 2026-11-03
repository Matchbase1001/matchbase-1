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
  HISTORICAL_BUILT_IN_PERMISSIONS_V1,
  HISTORICAL_WORKPLACE_MANAGER_WITH_REQUESTS,
} from "./permission-set-history";

export type AccessReviewItem = {
  id: string;
  orgId: string;
  setId: string;
  setName: string;
  builtIn: BuiltInSetKey;
  status: "pending_owner_review" | "accepted_proposed" | "kept_custom";
  currentPermissions: Permission[];
  proposedPermissions: Permission[];
  currentAssignedJobsOnly: boolean;
  proposedAssignedJobsOnly: boolean;
  reason: string;
  createdAt: string;
  resolvedAt?: string;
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

/** Apply an owner decision on a review item; updates the set when accepting proposed. */
export function applyAccessReviewDecision(
  sets: PermissionSet[],
  item: AccessReviewItem,
  decision: "accepted_proposed" | "kept_custom",
  now = new Date().toISOString(),
): { sets: PermissionSet[]; item: AccessReviewItem } {
  const nextSets = sets.map((s) => ({ ...s, permissions: [...s.permissions] }));
  const set = nextSets.find((s) => s.id === item.setId);
  const nextItem: AccessReviewItem = {
    ...item,
    status: decision,
    resolvedAt: now,
  };
  if (decision === "accepted_proposed" && set) {
    set.permissions = [...item.proposedPermissions];
    set.assignedJobsOnly = item.proposedAssignedJobsOnly;
    set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
    const def = BUILT_IN_SETS[item.builtIn];
    if (def) {
      set.name = def.name;
      set.description = def.description;
      set.level = def.level;
    }
  } else if (decision === "kept_custom" && set) {
    // Stamp version so we do not re-queue, but keep custom permissions.
    set.defaultsVersion = BUILT_IN_DEFAULTS_VERSION;
  }
  return { sets: nextSets, item: nextItem };
}
