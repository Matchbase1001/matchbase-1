import type { Metadata } from "next";
import { WorkspaceInvitePublic } from "@/components/workforce/workspace-invite-public";
import { getSessionUser } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { listEmploymentsForUser, loadOrganisationBrief } from "@/server/queries/workplace";
import { effectiveWorkspaceInviteStatus, getWorkspaceInviteByToken } from "@/server/services/workspace-invites";
import { workspaceInviteAcceptedCookie, workspaceInviteDeclinedCookie } from "@/server/actions/workspace-invites";

export const metadata: Metadata = { title: "Join a Matchbase Teams workspace", robots: { index: false } };

export default async function WorkspaceJoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await getWorkspaceInviteByToken(token);
  if (!invite) {
    return (
      <div className="rounded-xl border border-border bg-surface p-6">
        <h1 className="text-xl font-semibold">This invitation isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-muted-foreground">It may have expired, been withdrawn, or already been used. Ask the employer for a new link.</p>
      </div>
    );
  }

  const org =
    dataMode() === "demo"
      ? db().organisations.find((item) => item.id === invite.orgId)
      : await loadOrganisationBrief(invite.orgId);
  const workplace = org?.workplaces?.find((item) => item.id === invite.workplaceId);
  const session = await getSessionUser();
  const acceptedCookie = await workspaceInviteAcceptedCookie(token);
  const declinedCookie = await workspaceInviteDeclinedCookie(token);
  const status = effectiveWorkspaceInviteStatus(invite);
  const alreadyJoined = session
    ? (await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId })).some(
        (employment) =>
          employment.orgId === invite.orgId &&
          employment.status !== "ended" &&
          employment.workplaceIds.includes(invite.workplaceId),
      )
    : false;

  return (
    <div className="rounded-xl border border-border bg-surface p-6">
      <WorkspaceInvitePublic
        token={token}
        companyName={invite.orgName ?? org?.name ?? "Company"}
        workspaceName={invite.workplaceLabel ?? workplace?.label ?? "this workspace"}
        roleTitle={invite.roleTitle}
        message={invite.message}
        status={declinedCookie && status !== "joined" ? "declined" : status}
        signedIn={Boolean(session)}
        alreadyAccepted={acceptedCookie}
        alreadyMember={alreadyJoined}
      />
    </div>
  );
}
