import { describe, expect, it } from "vitest";
import { accessReviewItemToRow, mapAccessReviewRow } from "@/lib/access/access-review-map";
import type { AccessReviewItem } from "@/lib/access/reconcile-built-in-sets";

describe("access-review-map", () => {
  it("maps snake_case supabase rows including resolution columns", () => {
    const item = mapAccessReviewRow({
      id: "arv_1",
      org_id: "org_1",
      set_id: "pset_1",
      set_name: "Recruiter",
      built_in: "recruiter",
      status: "kept_custom",
      current_permissions: ["jobs:create", "applications:view"],
      proposed_permissions: ["jobs:create"],
      current_assigned_jobs_only: false,
      proposed_assigned_jobs_only: false,
      reason: "Customised beyond historical defaults",
      created_at: "2026-11-01T00:00:00.000Z",
      resolved_at: "2026-11-02T00:00:00.000Z",
      resolved_by: "user_owner",
      resolution_note: "Keeping custom hiring scopes for Melbourne.",
      alternative_set_id: null,
      expected_fingerprint: "fp_abc",
    });
    expect(item).toMatchObject({
      id: "arv_1",
      orgId: "org_1",
      setId: "pset_1",
      status: "kept_custom",
      resolvedBy: "user_owner",
      resolutionNote: "Keeping custom hiring scopes for Melbourne.",
      expectedFingerprint: "fp_abc",
      currentPermissions: ["jobs:create", "applications:view"],
    });
  });

  it("round-trips domain item to row without dropping resolution fields", () => {
    const item: AccessReviewItem = {
      id: "arv_2",
      orgId: "org_1",
      setId: "pset_2",
      setName: "Workplace manager",
      builtIn: "workplace_manager",
      status: "reassigned",
      currentPermissions: ["roster:view"],
      proposedPermissions: ["roster:view", "roster:edit"],
      currentAssignedJobsOnly: false,
      proposedAssignedJobsOnly: false,
      reason: "Ambiguous",
      createdAt: "2026-11-01T00:00:00.000Z",
      resolvedAt: "2026-11-03T00:00:00.000Z",
      resolvedBy: "user_1",
      resolutionNote: "Move to hiring manager instead.",
      alternativeSetId: "pset_hm",
      expectedFingerprint: "fp_x",
    };
    const row = accessReviewItemToRow(item);
    expect(row.alternative_set_id).toBe("pset_hm");
    expect(row.resolution_note).toBe("Move to hiring manager instead.");
    expect(mapAccessReviewRow(row)).toEqual(item);
  });
});
