import type { BuiltInSetKey, Permission } from "@/lib/access/permissions";
import type { AccessReviewItem, AccessReviewStatus } from "@/lib/access/reconcile-built-in-sets";

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function rowToCamel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  return out as T;
}

/** Map a Supabase access_review_items row to the domain review item. */
export function mapAccessReviewRow(row: Record<string, unknown>): AccessReviewItem {
  const camel = rowToCamel<{
    id: string;
    orgId: string;
    setId: string;
    setName: string;
    builtIn: string;
    status: AccessReviewStatus;
    currentPermissions: string[];
    proposedPermissions: string[];
    currentAssignedJobsOnly: boolean;
    proposedAssignedJobsOnly: boolean;
    reason: string;
    createdAt: string;
    resolvedAt?: string | null;
    resolvedBy?: string | null;
    resolutionNote?: string | null;
    alternativeSetId?: string | null;
    expectedFingerprint?: string | null;
  }>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    setId: String(camel.setId),
    setName: String(camel.setName ?? ""),
    builtIn: camel.builtIn as BuiltInSetKey,
    status: camel.status,
    currentPermissions: (Array.isArray(camel.currentPermissions) ? camel.currentPermissions : []).map(
      String,
    ) as Permission[],
    proposedPermissions: (Array.isArray(camel.proposedPermissions) ? camel.proposedPermissions : []).map(
      String,
    ) as Permission[],
    currentAssignedJobsOnly: Boolean(camel.currentAssignedJobsOnly),
    proposedAssignedJobsOnly: Boolean(camel.proposedAssignedJobsOnly),
    reason: String(camel.reason ?? ""),
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    resolvedAt: camel.resolvedAt ? String(camel.resolvedAt) : undefined,
    resolvedBy: camel.resolvedBy ? String(camel.resolvedBy) : undefined,
    resolutionNote: camel.resolutionNote ? String(camel.resolutionNote) : undefined,
    alternativeSetId: camel.alternativeSetId ? String(camel.alternativeSetId) : undefined,
    expectedFingerprint: camel.expectedFingerprint ? String(camel.expectedFingerprint) : undefined,
  };
}

export function accessReviewItemToRow(item: AccessReviewItem): Record<string, unknown> {
  return {
    id: item.id,
    org_id: item.orgId,
    set_id: item.setId,
    set_name: item.setName,
    built_in: item.builtIn,
    status: item.status,
    current_permissions: item.currentPermissions,
    proposed_permissions: item.proposedPermissions,
    current_assigned_jobs_only: item.currentAssignedJobsOnly,
    proposed_assigned_jobs_only: item.proposedAssignedJobsOnly,
    reason: item.reason,
    created_at: item.createdAt,
    resolved_at: item.resolvedAt ?? null,
    resolved_by: item.resolvedBy ?? null,
    resolution_note: item.resolutionNote ?? null,
    alternative_set_id: item.alternativeSetId ?? null,
    expected_fingerprint: item.expectedFingerprint ?? null,
  };
}
