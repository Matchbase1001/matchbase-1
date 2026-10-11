import type { Metadata } from "next";
import { brand } from "@/config/brand";
import { EditMemberDialog, InvitationActions, InviteMemberDialog, RemoveMemberButton } from "@/components/team/team-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ORG_ROLE_LABELS } from "@/lib/domain/labels";
import { ROLE_PERMISSIONS } from "@/server/auth/permissions";
import { formatDate, relativeTime } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { userName } from "@/server/queries/employer";

export const metadata: Metadata = { title: "Team" };

const PERMISSION_GROUPS: { label: string; perms: (typeof ROLE_PERMISSIONS)["owner"] }[] = [
  { label: "Create and edit jobs", perms: ["jobs:create", "jobs:edit"] },
  { label: "Review applications", perms: ["applications:view"] },
  { label: "Move to offer or hired", perms: ["applications:move_sensitive"] },
  { label: "Send clarification questions", perms: ["clarifications:send"] },
  { label: "Run simulator and Workforce Puzzle", perms: ["scenarios:run", "workforce:run"] },
  { label: "Apply scenarios to live jobs", perms: ["scenarios:apply"] },
  { label: "Search and invite from marketplace", perms: ["marketplace:search", "marketplace:invite"] },
  { label: "Manage team and settings", perms: ["team:manage", "settings:manage"] },
  { label: "Manage billing", perms: ["billing:manage"] },
];

export default async function TeamPage() {
  const ctx = await requireEmployer();
  const state = db();
  const canManage = ctx.can("team:manage");
  const members = state.members.filter((m) => m.orgId === ctx.org.id);
  const invitations = state.orgInvitations.filter((i) => i.orgId === ctx.org.id && i.status === "pending");
  const jobs = state.jobs.filter((j) => j.orgId === ctx.org.id && j.status !== "closed").map((j) => ({ id: j.id, title: j.title }));
  const jobTitle = new Map(state.jobs.map((j) => [j.id, j.title]));
  const seatLimit = ctx.plan.limits.seats;
  const canAssignOwner = ctx.member.role === "owner";

  return (
    <>
      <PageHeader
        title="Team"
        description={`${members.length} member${members.length === 1 ? "" : "s"}${seatLimit ? ` of ${seatLimit} seats on the ${ctx.plan.name} plan` : ""}. Permissions are enforced on the server for every action.`}
        actions={canManage ? <InviteMemberDialog jobs={jobs} canAssignOwner={canAssignOwner} siteUrl={brand.siteUrl} /> : null}
      />

      <Card>
        <CardContent className="px-0 py-0">
          <Table>
            <THead>
              <TR>
                <TH className="pl-5">Member</TH>
                <TH>Role</TH>
                <TH>Access</TH>
                <TH>Joined</TH>
                {canManage ? <TH className="pr-5 text-right">Actions</TH> : null}
              </TR>
            </THead>
            <TBody>
              {members.map((m) => {
                const user = state.users.find((u) => u.id === m.userId);
                const name = user?.name ?? "Unknown";
                return (
                  <TR key={m.id}>
                    <TD className="pl-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={name} />
                        <div>
                          <p className="text-sm font-medium">
                            {name} {m.userId === ctx.user.id ? <span className="text-xs font-normal text-muted-foreground">(you)</span> : null}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {user?.email}
                            {m.title ? ` · ${m.title}` : ""}
                          </p>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <Badge tone={m.role === "owner" ? "navy" : m.role === "hiring_manager" ? "neutral" : "primary"}>{ORG_ROLE_LABELS[m.role]}</Badge>
                    </TD>
                    <TD className="max-w-xs text-[13px] text-muted-foreground">
                      {m.role === "hiring_manager"
                        ? m.assignedJobIds.length
                          ? m.assignedJobIds
                              .map((id) => jobTitle.get(id))
                              .filter(Boolean)
                              .join(", ")
                          : "No jobs assigned"
                        : "All jobs"}
                    </TD>
                    <TD className="text-[13px] text-muted-foreground">{formatDate(m.joinedAt)}</TD>
                    {canManage ? (
                      <TD className="pr-5">
                        <div className="flex justify-end gap-1">
                          {m.role !== "owner" || canAssignOwner ? (
                            <EditMemberDialog memberId={m.id} name={name} initial={{ role: m.role, title: m.title, assignedJobIds: m.assignedJobIds }} jobs={jobs} canAssignOwner={canAssignOwner} />
                          ) : null}
                          {m.userId !== ctx.user.id && (m.role !== "owner" || canAssignOwner) ? <RemoveMemberButton memberId={m.id} name={name} /> : null}
                        </div>
                      </TD>
                    ) : null}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </CardContent>
      </Card>

      {invitations.length ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Pending invitations</CardTitle>
            <CardDescription>Email delivery isn&apos;t configured. Share each link directly with the person invited.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <ul className="divide-y divide-border">
              {invitations.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium">{i.email}</p>
                    <p className="text-xs text-muted-foreground">
                      {ORG_ROLE_LABELS[i.role]} · invited by {userName(i.invitedBy)} {relativeTime(i.createdAt)}
                    </p>
                  </div>
                  {canManage ? <InvitationActions id={i.id} siteUrl={brand.siteUrl} /> : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>What each role can do</CardTitle>
          <CardDescription>Hiring managers only see jobs they&apos;re assigned to. Platform administrators can&apos;t see candidate details by default.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          <Table>
            <THead>
              <TR>
                <TH className="pl-5">Permission</TH>
                {(["owner", "admin", "recruiter", "hiring_manager"] as const).map((r) => (
                  <TH key={r} className="text-center last:pr-5">
                    {r === "owner" ? "Owner" : ORG_ROLE_LABELS[r]}
                  </TH>
                ))}
              </TR>
            </THead>
            <TBody>
              {PERMISSION_GROUPS.map((g) => (
                <TR key={g.label}>
                  <TD className="pl-5 text-[13px]">{g.label}</TD>
                  {(["owner", "admin", "recruiter", "hiring_manager"] as const).map((r) => {
                    const has = g.perms.every((p) => ROLE_PERMISSIONS[r].includes(p));
                    return (
                      <TD key={r} className="text-center last:pr-5">
                        <span className={has ? "text-positive-fg" : "text-muted-foreground"} aria-label={has ? "Allowed" : "Not allowed"}>
                          {has ? "✓" : "—"}
                        </span>
                      </TD>
                    );
                  })}
                </TR>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
