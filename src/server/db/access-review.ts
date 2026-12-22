import "server-only";
import {
  accessReviewItemToRow,
  mapAccessReviewRow,
} from "@/lib/access/access-review-map";
import type { AccessReviewItem } from "@/lib/access/reconcile-built-in-sets";
import type { PermissionSet } from "@/lib/domain/types";
import { StorageError } from "@/server/db/errors";
import { dataMode } from "@/server/db/mode";
import { userClient } from "@/server/supabase/clients";

export { mapAccessReviewRow };

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function rowToCamel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  return out as T;
}

function permissionSetToUpdate(set: PermissionSet): Record<string, unknown> {
  return {
    name: set.name,
    description: set.description,
    level: set.level,
    permissions: set.permissions,
    assigned_jobs_only: set.assignedJobsOnly,
    defaults_version: set.defaultsVersion ?? null,
  };
}

export async function listAccessReviewItems(orgId: string): Promise<AccessReviewItem[]> {
  if (dataMode() !== "supabase") {
    throw new StorageError("listAccessReviewItems requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();
  const { data, error } = await sb.from("access_review_items").select("*").eq("org_id", orgId);
  if (error) {
    throw new StorageError(`Failed to load access review items: ${error.message}`, "unavailable", {
      cause: error,
    });
  }
  return (data ?? []).map((r) => mapAccessReviewRow(r as Record<string, unknown>));
}

export async function listOrgPermissionSets(orgId: string): Promise<PermissionSet[]> {
  if (dataMode() !== "supabase") {
    throw new StorageError("listOrgPermissionSets requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();
  const { data, error } = await sb.from("permission_sets").select("*").eq("org_id", orgId);
  if (error) {
    throw new StorageError(`Failed to load permission sets: ${error.message}`, "unavailable", {
      cause: error,
    });
  }
  return (data ?? []).map((row) => {
    const camel = rowToCamel<PermissionSet>(row as Record<string, unknown>);
    return {
      id: String(camel.id),
      orgId: String(camel.orgId),
      name: String(camel.name ?? ""),
      description: String(camel.description ?? ""),
      level: camel.level ?? "standard",
      permissions: Array.isArray(camel.permissions) ? camel.permissions.map(String) : [],
      assignedJobsOnly: Boolean(camel.assignedJobsOnly),
      builtIn: camel.builtIn,
      createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
      defaultsVersion: camel.defaultsVersion,
    };
  });
}

export type AccessReviewMemberSummary = {
  userId: string;
  name: string;
  permissionSetId: string | undefined;
  role: string;
};

/** Members + pending invitations affected by a permission set (supabase). */
export async function loadAccessReviewContext(orgId: string): Promise<{
  reviews: AccessReviewItem[];
  sets: PermissionSet[];
  members: AccessReviewMemberSummary[];
  invitationCountsBySet: Record<string, number>;
}> {
  if (dataMode() !== "supabase") {
    throw new StorageError("loadAccessReviewContext requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();
  const [reviewsRes, setsRes, membersRes, invRes] = await Promise.all([
    sb.from("access_review_items").select("*").eq("org_id", orgId),
    sb.from("permission_sets").select("*").eq("org_id", orgId),
    sb
      .from("org_members")
      .select("user_id, role, permission_set_id, legal_name, profiles:user_id(name)")
      .eq("org_id", orgId),
    sb
      .from("org_invitations")
      .select("permission_set_id")
      .eq("org_id", orgId)
      .eq("status", "pending"),
  ]);
  if (reviewsRes.error) {
    throw new StorageError(`Failed to load access reviews: ${reviewsRes.error.message}`, "unavailable", {
      cause: reviewsRes.error,
    });
  }
  if (setsRes.error) {
    throw new StorageError(`Failed to load permission sets: ${setsRes.error.message}`, "unavailable", {
      cause: setsRes.error,
    });
  }
  if (membersRes.error) {
    throw new StorageError(`Failed to load members: ${membersRes.error.message}`, "unavailable", {
      cause: membersRes.error,
    });
  }
  if (invRes.error) {
    throw new StorageError(`Failed to load invitations: ${invRes.error.message}`, "unavailable", {
      cause: invRes.error,
    });
  }

  const members: AccessReviewMemberSummary[] = (membersRes.data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    const profile = r.profiles as { name?: string } | null;
    return {
      userId: String(r.user_id),
      name: String(profile?.name ?? r.legal_name ?? r.user_id),
      permissionSetId: r.permission_set_id ? String(r.permission_set_id) : undefined,
      role: String(r.role ?? ""),
    };
  });

  const invitationCountsBySet: Record<string, number> = {};
  for (const row of invRes.data ?? []) {
    const setId = (row as { permission_set_id?: string }).permission_set_id;
    if (!setId) continue;
    invitationCountsBySet[setId] = (invitationCountsBySet[setId] ?? 0) + 1;
  }

  const sets = (setsRes.data ?? []).map((row) => {
    const camel = rowToCamel<PermissionSet>(row as Record<string, unknown>);
    return {
      id: String(camel.id),
      orgId: String(camel.orgId),
      name: String(camel.name ?? ""),
      description: String(camel.description ?? ""),
      level: camel.level ?? "standard",
      permissions: Array.isArray(camel.permissions) ? camel.permissions.map(String) : [],
      assignedJobsOnly: Boolean(camel.assignedJobsOnly),
      builtIn: camel.builtIn,
      createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
      defaultsVersion: camel.defaultsVersion,
    };
  });

  return {
    reviews: (reviewsRes.data ?? []).map((r) => mapAccessReviewRow(r as Record<string, unknown>)),
    sets,
    members,
    invitationCountsBySet,
  };
}

/** Upsert pending review rows and update permission sets after reconciliation. */
export async function persistReconciliation(opts: {
  orgId: string;
  sets: PermissionSet[];
  pendingReviews: AccessReviewItem[];
  updatedSetIds: string[];
  createdSets: PermissionSet[];
}): Promise<void> {
  if (dataMode() !== "supabase") {
    throw new StorageError("persistReconciliation requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();

  for (const set of opts.createdSets) {
    const { error } = await sb.from("permission_sets").upsert({
      id: set.id,
      org_id: set.orgId,
      name: set.name,
      description: set.description,
      level: set.level,
      permissions: set.permissions,
      assigned_jobs_only: set.assignedJobsOnly,
      built_in: set.builtIn ?? null,
      defaults_version: set.defaultsVersion ?? null,
      created_at: set.createdAt,
    });
    if (error) {
      throw new StorageError(`Failed to create permission set ${set.id}: ${error.message}`, "unavailable", {
        cause: error,
      });
    }
  }

  for (const id of opts.updatedSetIds) {
    const set = opts.sets.find((s) => s.id === id);
    if (!set) continue;
    const { error } = await sb.from("permission_sets").update(permissionSetToUpdate(set)).eq("id", id).eq("org_id", opts.orgId);
    if (error) {
      throw new StorageError(`Failed to update permission set ${id}: ${error.message}`, "unavailable", {
        cause: error,
      });
    }
  }

  // Stamp defaults_version on sets that were already current / kept.
  for (const set of opts.sets) {
    if (opts.updatedSetIds.includes(set.id) || opts.createdSets.some((c) => c.id === set.id)) continue;
    if (set.defaultsVersion == null) continue;
    const { error } = await sb
      .from("permission_sets")
      .update({ defaults_version: set.defaultsVersion })
      .eq("id", set.id)
      .eq("org_id", opts.orgId);
    if (error) {
      throw new StorageError(`Failed to stamp defaults_version on ${set.id}: ${error.message}`, "unavailable", {
        cause: error,
      });
    }
  }

  for (const item of opts.pendingReviews) {
    const { error } = await sb.from("access_review_items").upsert(accessReviewItemToRow(item), {
      onConflict: "id",
      ignoreDuplicates: false,
    });
    if (error) {
      // Unique pending (org_id, set_id) — treat conflict as idempotent success.
      if (error.code === "23505") continue;
      throw new StorageError(`Failed to upsert access review ${item.id}: ${error.message}`, "unavailable", {
        cause: error,
      });
    }
  }
}

export async function saveLivePermissionSet(set: PermissionSet): Promise<void> {
  if (dataMode() !== "supabase") {
    throw new StorageError("saveLivePermissionSet requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();
  const { error } = await sb.from("permission_sets").upsert({
    id: set.id,
    org_id: set.orgId,
    name: set.name,
    description: set.description,
    level: set.level,
    permissions: set.permissions,
    assigned_jobs_only: set.assignedJobsOnly,
    built_in: set.builtIn ?? null,
    defaults_version: set.defaultsVersion ?? null,
    created_at: set.createdAt,
  });
  if (error) throw new StorageError(`Failed to save permission set ${set.id}: ${error.message}`, "unavailable", { cause: error });
}

export async function deleteLivePermissionSet(orgId: string, id: string): Promise<void> {
  if (dataMode() !== "supabase") {
    throw new StorageError("deleteLivePermissionSet requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();
  const { error } = await sb.from("permission_sets").delete().eq("id", id).eq("org_id", orgId);
  if (error) throw new StorageError(`Failed to delete permission set ${id}: ${error.message}`, "unavailable", { cause: error });
}

export async function persistAccessReviewResolution(opts: {
  orgId: string;
  item: AccessReviewItem;
  updatedSet?: PermissionSet;
  /** Move members + pending invitations from → to. */
  reassign?: { fromSetId: string; toSetId: string };
}): Promise<{ moved: number }> {
  if (dataMode() !== "supabase") {
    throw new StorageError("persistAccessReviewResolution requires APP_DATA_MODE=supabase", "forbidden");
  }
  const sb = await userClient();

  if (opts.updatedSet) {
    const { error } = await sb
      .from("permission_sets")
      .update(permissionSetToUpdate(opts.updatedSet))
      .eq("id", opts.updatedSet.id)
      .eq("org_id", opts.orgId);
    if (error) {
      throw new StorageError(`Failed to update permission set: ${error.message}`, "unavailable", {
        cause: error,
      });
    }
  }

  const { data: existing, error: readErr } = await sb
    .from("access_review_items")
    .select("status")
    .eq("id", opts.item.id)
    .eq("org_id", opts.orgId)
    .maybeSingle();
  if (readErr) {
    throw new StorageError(`Failed to re-read access review: ${readErr.message}`, "unavailable", {
      cause: readErr,
    });
  }
  // Idempotent: already resolved with same status → success.
  if (existing && existing.status !== "pending_owner_review" && existing.status === opts.item.status) {
    return { moved: 0 };
  }
  if (existing && existing.status !== "pending_owner_review") {
    throw new StorageError("This review is already resolved.", "conflict");
  }

  const { error: writeErr } = await sb
    .from("access_review_items")
    .update({
      status: opts.item.status,
      resolved_at: opts.item.resolvedAt ?? null,
      resolved_by: opts.item.resolvedBy ?? null,
      resolution_note: opts.item.resolutionNote ?? null,
      alternative_set_id: opts.item.alternativeSetId ?? null,
    })
    .eq("id", opts.item.id)
    .eq("org_id", opts.orgId)
    .eq("status", "pending_owner_review");
  if (writeErr) {
    throw new StorageError(`Failed to resolve access review: ${writeErr.message}`, "unavailable", {
      cause: writeErr,
    });
  }

  let moved = 0;
  if (opts.reassign) {
    const { data: members, error: mErr } = await sb
      .from("org_members")
      .update({ permission_set_id: opts.reassign.toSetId })
      .eq("org_id", opts.orgId)
      .eq("permission_set_id", opts.reassign.fromSetId)
      .neq("role", "owner")
      .select("id");
    if (mErr) {
      throw new StorageError(`Failed to reassign members: ${mErr.message}`, "unavailable", { cause: mErr });
    }
    moved += members?.length ?? 0;

    const { data: invs, error: iErr } = await sb
      .from("org_invitations")
      .update({ permission_set_id: opts.reassign.toSetId })
      .eq("org_id", opts.orgId)
      .eq("permission_set_id", opts.reassign.fromSetId)
      .eq("status", "pending")
      .select("id");
    if (iErr) {
      throw new StorageError(`Failed to reassign invitations: ${iErr.message}`, "unavailable", {
        cause: iErr,
      });
    }
    moved += invs?.length ?? 0;
  }

  return { moved };
}
