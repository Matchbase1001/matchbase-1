import type { Metadata } from "next";
import { LockNowButton } from "@/components/access/passcode-prompt";
import { sensitiveAreaBlock } from "@/components/access/sensitive-area-gate";
import { AccessReviewSection } from "@/components/team/access-review-panel";
import { DeletePermissionSetButton, PermissionSetDialog } from "@/components/team/permission-set-dialog";
import { TeamTabs } from "@/components/team/team-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { ALL_PERMISSIONS, LEVEL_PRESETS, PERMISSION_GROUPS, PERMISSION_LABELS } from "@/lib/access/permissions";
import type { AccessReviewItem } from "@/lib/access/reconcile-built-in-sets";
import type { PermissionSet } from "@/lib/domain/types";
import { requireEmployer } from "@/server/auth/session";
import { loadAccessReviewContext } from "@/server/db/access-review";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { orgPermissionSets } from "@/server/queries/team";

export const metadata: Metadata = { title: "Permissions" };

export default async function PermissionsPage() {
  const ctx = await requireEmployer();
  const blocked = await sensitiveAreaBlock(ctx, "team", "Only people whose permission set includes managing the team can view and change permission sets.");
  if (blocked) return blocked;

  const grantable = ctx.access.isOwner ? ALL_PERMISSIONS : ctx.access.permissions.filter((p) => p !== "billing:manage");

  let sets: PermissionSet[];
  let owners: number;
  let reviews: AccessReviewItem[];
  let membersIn: (id: string) => number;
  let reviewCards: {
    id: string;
    setId: string;
    setName: string;
    builtIn: string;
    reason: string;
    currentPermissions: string[];
    proposedPermissions: string[];
    currentAssignedJobsOnly: boolean;
    proposedAssignedJobsOnly: boolean;
    createdAt: string;
    affectedMembers: { userId: string; name: string }[];
    affectedInvitations: number;
    alternativeSets: { id: string; name: string }[];
  }[];

  if (dataMode() === "supabase") {
    const loaded = await loadAccessReviewContext(ctx.org.id);
    sets = loaded.sets.sort((a, b) => a.name.localeCompare(b.name));
    reviews = loaded.reviews;
    owners = loaded.members.filter((m) => m.role === "owner").length;
    membersIn = (id: string) =>
      loaded.members.filter((m) => m.permissionSetId === id && m.role !== "owner").length;
    const pendingReviews = reviews.filter((r) => r.status === "pending_owner_review");
    reviewCards = pendingReviews.map((r) => ({
      id: r.id,
      setId: r.setId,
      setName: r.setName,
      builtIn: r.builtIn,
      reason: r.reason,
      currentPermissions: r.currentPermissions,
      proposedPermissions: r.proposedPermissions,
      currentAssignedJobsOnly: r.currentAssignedJobsOnly,
      proposedAssignedJobsOnly: r.proposedAssignedJobsOnly,
      createdAt: r.createdAt,
      affectedMembers: loaded.members
        .filter((m) => m.permissionSetId === r.setId && m.role !== "owner")
        .map((m) => ({ userId: m.userId, name: m.name })),
      affectedInvitations: loaded.invitationCountsBySet[r.setId] ?? 0,
      alternativeSets: sets.filter((s) => s.id !== r.setId).map((s) => ({ id: s.id, name: s.name })),
    }));
  } else {
    const state = db();
    sets = orgPermissionSets(ctx.org.id);
    reviews = (state.accessReviewItems ?? []).filter((r) => r.orgId === ctx.org.id);
    owners = state.members.filter((m) => m.orgId === ctx.org.id && m.role === "owner").length;
    membersIn = (id: string) => state.members.filter((m) => m.orgId === ctx.org.id && m.permissionSetId === id).length;
    const pendingReviews = reviews.filter((r) => r.status === "pending_owner_review");
    reviewCards = pendingReviews.map((r) => {
      const members = state.members
        .filter((m) => m.orgId === ctx.org.id && m.permissionSetId === r.setId && m.role !== "owner")
        .map((m) => ({
          userId: m.userId,
          name: state.users.find((u) => u.id === m.userId)?.name ?? m.legalName ?? m.userId,
        }));
      const invitations = state.orgInvitations.filter(
        (i) => i.orgId === ctx.org.id && i.permissionSetId === r.setId && i.status === "pending",
      ).length;
      return {
        id: r.id,
        setId: r.setId,
        setName: r.setName,
        builtIn: r.builtIn,
        reason: r.reason,
        currentPermissions: r.currentPermissions,
        proposedPermissions: r.proposedPermissions,
        currentAssignedJobsOnly: r.currentAssignedJobsOnly,
        proposedAssignedJobsOnly: r.proposedAssignedJobsOnly,
        createdAt: r.createdAt,
        affectedMembers: members,
        affectedInvitations: invitations,
        alternativeSets: sets.filter((s) => s.id !== r.setId).map((s) => ({ id: s.id, name: s.name })),
      };
    });
  }

  const pendingReviews = reviews.filter((r) => r.status === "pending_owner_review");
  const resolvedReviews = reviews
    .filter((r) => r.status !== "pending_owner_review")
    .sort((a, b) => (b.resolvedAt ?? "").localeCompare(a.resolvedAt ?? ""))
    .slice(0, 20);

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Permission sets"
        description="Decide what people can see and do. Assign one set per teammate — editing a set updates everyone on it. Small teams that need prepare+approve payroll should use Payroll desk, not two sets."
        actions={
          <>
            <LockNowButton />
            <PermissionSetDialog grantable={grantable} />
          </>
        }
      />
      <TeamTabs active="permissions" />

      <AccessReviewSection
        pending={reviewCards}
        resolved={resolvedReviews.map((r) => ({
          id: r.id,
          setName: r.setName,
          status: r.status,
          resolvedAt: r.resolvedAt,
          resolutionNote: r.resolutionNote,
        }))}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Account owner</CardTitle>
              <Badge tone="navy">Highest access</Badge>
            </div>
            <CardDescription>Everything, including billing and transferring ownership. Can&apos;t be changed. Always an authorised representative.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-[13px] text-muted-foreground">
              {owners} account owner{owners === 1 ? "" : "s"}
            </p>
          </CardContent>
        </Card>

        {sets.map((s) => {
          const count = membersIn(s.id);
          const preset = LEVEL_PRESETS[s.level]?.permissions ?? [];
          const customised = preset.length !== s.permissions.length || preset.some((p) => !s.permissions.includes(p));
          const editable = s.builtIn !== "full_access" && (ctx.access.isOwner || !s.permissions.includes("billing:manage"));
          return (
            <Card key={s.id} data-testid={`permission-set-${s.name}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{s.name}</CardTitle>
                    <Badge tone="outline">
                      {LEVEL_PRESETS[s.level]?.label ?? s.level}
                      {customised ? " · customised" : ""}
                    </Badge>
                    {s.builtIn ? <Badge tone="neutral">Built-in</Badge> : null}
                    {pendingReviews.some((r) => r.setId === s.id) ? <Badge tone="warning">Review</Badge> : null}
                  </div>
                  <CardDescription className="mt-1">{s.description || "No description."}</CardDescription>
                </div>
                <div className="flex shrink-0 gap-1">
                  {editable ? (
                    <PermissionSetDialog
                      setId={s.id}
                      builtIn={!!s.builtIn}
                      grantable={grantable}
                      initial={{ name: s.name, description: s.description, level: s.level, permissions: s.permissions, assignedJobsOnly: s.assignedJobsOnly }}
                    />
                  ) : null}
                  {editable && !s.builtIn ? <DeletePermissionSetButton setId={s.id} name={s.name} /> : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-[13px] text-muted-foreground">
                  {count} team member{count === 1 ? "" : "s"}
                  {s.assignedJobsOnly ? " · only assigned jobs" : " · all jobs in their locations"}
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {PERMISSION_GROUPS.map((g) => {
                    const has = g.permissions.filter((p) => s.permissions.includes(p));
                    return (
                      <li key={g.label}>
                        <Badge tone={has.length === g.permissions.length ? "positive" : has.length ? "primary" : "neutral"} title={has.map((p) => PERMISSION_LABELS[p]).join(", ") || "None"}>
                          {g.label} {has.length}/{g.permissions.length}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
                {s.builtIn === "full_access" ? <p className="text-xs text-muted-foreground">Full access can&apos;t be edited. People with it are authorised representatives automatically.</p> : null}
                {s.builtIn === "payroll_desk" ? (
                  <p className="text-xs text-muted-foreground">
                    Combined prepare + approve for small teams. Prefer separate Payroll operator and Payroll approver where duties must be split.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
