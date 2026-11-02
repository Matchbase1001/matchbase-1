import type { Metadata } from "next";
import { LockNowButton } from "@/components/access/passcode-prompt";
import { sensitiveAreaBlock } from "@/components/access/sensitive-area-gate";
import { DeletePermissionSetButton, PermissionSetDialog } from "@/components/team/permission-set-dialog";
import { TeamTabs } from "@/components/team/team-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { ALL_PERMISSIONS, LEVEL_PRESETS, PERMISSION_GROUPS, PERMISSION_LABELS } from "@/lib/access/permissions";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { orgPermissionSets } from "@/server/queries/team";

export const metadata: Metadata = { title: "Permissions" };

export default async function PermissionsPage() {
  const ctx = await requireEmployer();
  const blocked = await sensitiveAreaBlock(ctx, "team", "Only people whose permission set includes managing the team can view and change permission sets.");
  if (blocked) return blocked;
  const state = db();
  const sets = orgPermissionSets(ctx.org.id);
  const grantable = ctx.access.isOwner ? ALL_PERMISSIONS : ctx.access.permissions.filter((p) => p !== "billing:manage");
  const membersIn = (id: string) => state.members.filter((m) => m.orgId === ctx.org.id && m.permissionSetId === id).length;
  const owners = state.members.filter((m) => m.orgId === ctx.org.id && m.role === "owner").length;

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Permission sets"
        description="Decide what people can see and do. Assign a set to each teammate — editing one updates everyone on it."
        actions={
          <>
            <LockNowButton />
            <PermissionSetDialog grantable={grantable} />
          </>
        }
      />
      <TeamTabs active="permissions" />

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
          const preset = LEVEL_PRESETS[s.level].permissions;
          const customised = preset.length !== s.permissions.length || preset.some((p) => !s.permissions.includes(p));
          const editable = s.builtIn !== "full_access" && (ctx.access.isOwner || !s.permissions.includes("billing:manage"));
          return (
            <Card key={s.id} data-testid={`permission-set-${s.name}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{s.name}</CardTitle>
                    <Badge tone="outline">
                      {LEVEL_PRESETS[s.level].label}
                      {customised ? " · customised" : ""}
                    </Badge>
                    {s.builtIn ? <Badge tone="neutral">Built-in</Badge> : null}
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
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
