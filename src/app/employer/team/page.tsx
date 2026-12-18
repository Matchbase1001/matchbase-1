import type { Metadata } from "next";
import { brand } from "@/config/brand";
import { LockNowButton } from "@/components/access/passcode-prompt";
import { sensitiveAreaBlock } from "@/components/access/sensitive-area-gate";
import { EditMemberDialog, InvitationActions, InviteMemberDialog, RemoveMemberButton, ResetPasscodeButton } from "@/components/team/team-actions";
import { TeamTabs } from "@/components/team/team-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { describeLocations, resolveAccess } from "@/lib/access/member-access";
import { formatDate, relativeTime } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { userName } from "@/server/queries/employer";
import { locationOptions, orgPermissionSets, toSetOption } from "@/server/queries/team";
import { LOCATION_PRESETS } from "@/lib/jobs/details";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const ctx = await requireEmployer();
  const blocked = await sensitiveAreaBlock(ctx, "team", "Only people whose permission set includes managing the team can view and change team access.");
  if (blocked) return blocked;
  const live = dataMode() === "supabase";
  const state = live ? null : db();
  const sets = live ? [] : orgPermissionSets(ctx.org.id);
  const members = live
    ? ctx.memberships.filter((row) => row.org.id === ctx.org.id).map((row) => row.member)
    : state!.members.filter((m) => m.orgId === ctx.org.id);
  const invitations = live ? [] : state!.orgInvitations.filter((i) => i.orgId === ctx.org.id && i.status === "pending");
  const jobRows = live ? await getHiringRepo().listJobs(ctx.org.id) : state!.jobs.filter((j) => j.orgId === ctx.org.id);
  const jobTitle = new Map(jobRows.map((j) => [j.id, j.title]));
  const people = live
    ? new Map([[ctx.user.id, { name: ctx.user.name, email: ctx.user.email }]])
    : new Map(state!.users.map((user) => [user.id, { name: user.name, email: user.email }]));
  const seatLimit = ctx.plan.limits.seats;
  const options = {
    sets: sets.map(toSetOption),
    canAssignOwner: ctx.access.isOwner,
    jobs: jobRows.filter((j) => j.status !== "closed").map((j) => ({ id: j.id, title: j.title })),
    locations: live ? LOCATION_PRESETS.map((place) => place.city) : locationOptions(ctx.org.id),
    canAssignLocations: ctx.can("locations:assign"),
    myLocations: ctx.access.locations,
  };
  const setName = (id?: string) => (id ? (sets.find((s) => s.id === id)?.name ?? "Unknown set") : "Account owner");

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Who runs hiring"
        description={`${members.length} member${members.length === 1 ? "" : "s"}${seatLimit ? ` of ${seatLimit} seats on the ${ctx.plan.name} plan` : ""}. Permission sets and locations are enforced on every action.`}
        actions={
          <>
            <LockNowButton />
            <InviteMemberDialog options={options} siteUrl={brand.siteUrl} />
          </>
        }
      />
      <TeamTabs active="members" />

      <Card>
        <CardContent className="overflow-x-auto px-0 py-0">
          <Table>
            <THead>
              <TR>
                <TH className="pl-5">Team member</TH>
                <TH>Permission set</TH>
                <TH>Locations</TH>
                <TH>Passcode</TH>
                <TH>Joined</TH>
                <TH className="pr-5 text-right">Actions</TH>
              </TR>
            </THead>
            <TBody>
              {members.map((m) => {
                const user = people.get(m.userId);
                const name = user?.name ?? "Unknown";
                const access = resolveAccess(m, sets);
                const isSelf = m.userId === ctx.user.id;
                const manageable = (m.role !== "owner" || ctx.access.isOwner) && (ctx.access.isOwner || !access.permissions.includes("billing:manage"));
                return (
                  <TR key={m.id}>
                    <TD className="pl-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={name} />
                        <div>
                          <p className="text-sm font-medium">
                            {name} {isSelf ? <span className="text-xs font-normal text-muted-foreground">(you)</span> : null}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {user?.email}
                            {m.title ? ` · ${m.title}` : ""}
                          </p>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={access.isOwner ? "navy" : access.fullAccess ? "primary" : "neutral"}>{access.label}</Badge>
                        {access.authorisedRepresentative ? <Badge tone="outline">Authorised rep</Badge> : null}
                      </div>
                      {access.assignedJobsOnly ? (
                        <p className="mt-1 max-w-56 truncate text-xs text-muted-foreground">
                          {m.assignedJobIds.length
                            ? m.assignedJobIds
                                .map((id) => jobTitle.get(id))
                                .filter(Boolean)
                                .join(", ")
                            : "No jobs assigned"}
                        </p>
                      ) : null}
                    </TD>
                    <TD className="max-w-48 text-[13px] text-muted-foreground">{describeLocations(access.locations)}</TD>
                    <TD>{m.passcodeHash ? <Badge tone="positive">Set</Badge> : <Badge tone="warning">Not set</Badge>}</TD>
                    <TD className="text-[13px] text-muted-foreground">{formatDate(m.joinedAt)}</TD>
                    <TD className="pr-5">
                      <div className="flex justify-end gap-1">
                        {manageable ? (
                          <EditMemberDialog
                            memberId={m.id}
                            name={name}
                            options={options}
                            initial={{
                              title: m.title,
                              phone: m.phone ?? "",
                              legalName: m.legalName ?? "",
                              access: m.role === "owner" ? "owner" : (m.permissionSetId ?? ""),
                              locations: access.locations,
                              assignedJobIds: m.assignedJobIds,
                              authorisedRepresentative: !!m.authorisedRepresentative,
                            }}
                          />
                        ) : null}
                        {manageable && !isSelf && m.passcodeHash ? <ResetPasscodeButton memberId={m.id} name={name} /> : null}
                        {manageable && !isSelf ? <RemoveMemberButton memberId={m.id} name={name} /> : null}
                      </div>
                    </TD>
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
                      {i.role === "owner" ? "Account owner" : setName(i.permissionSetId)} · {describeLocations(i.locations ?? "all")} · invited by {userName(i.invitedBy)} {relativeTime(i.createdAt)}
                    </p>
                  </div>
                  <InvitationActions id={i.id} siteUrl={brand.siteUrl} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
