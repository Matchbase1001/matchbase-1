"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { declineWorkspaceInvite, joinWorkspaceInvite, markWorkspaceInviteAccepted } from "@/server/actions/workspace-invites";

export function WorkspaceInvitePublic({
  token,
  companyName,
  workspaceName,
  roleTitle,
  message,
  status,
  signedIn,
  alreadyAccepted,
  alreadyMember,
}: {
  token: string;
  companyName: string;
  workspaceName: string;
  roleTitle: string;
  message: string;
  status: string;
  signedIn: boolean;
  alreadyAccepted: boolean;
  alreadyMember: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmDecline, setConfirmDecline] = useState(false);
  const next = `/teams/join/${token}`;
  const header = (
    <div>
      <p className="text-sm text-muted-foreground">{companyName}</p>
      <h1 className="text-2xl font-semibold text-navy">Join {workspaceName}</h1>
      <p className="mt-2 text-sm">
        You are invited as <strong>{roleTitle}</strong>.
      </p>
      {message ? <p className="mt-2 text-sm text-muted-foreground">&ldquo;{message}&rdquo;</p> : null}
    </div>
  );

  if (status === "declined") {
    return <p className="text-sm text-muted-foreground">You declined this invitation. Nothing was added to your account.</p>;
  }
  if (alreadyMember) {
    return (
      <div className="space-y-3">
        <p className="text-sm">You have joined {workspaceName}.</p>
        <Button onClick={() => router.push("/candidate/employee")}>Open Matchbase Teams</Button>
      </div>
    );
  }
  if (status === "joined") {
    return <p className="text-sm text-muted-foreground">This invitation has already been used. Ask the employer for a new link.</p>;
  }
  if (status !== "pending" && status !== "accepted") {
    return <p className="text-sm text-muted-foreground">This invitation is {status}.</p>;
  }

  if (alreadyAccepted) {
    if (!signedIn) {
      return (
        <div className="space-y-4">
          {header}
          <p className="text-sm">Create your Matchbase account, or sign in, then join {workspaceName}.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => router.push(`/signup?next=${encodeURIComponent(next)}`)}>Create account</Button>
            <Button variant="secondary" onClick={() => router.push(`/login?next=${encodeURIComponent(next)}`)}>
              Sign in
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        {header}
        <p className="text-sm text-muted-foreground">
          Joining adds you to {companyName}&apos;s team at {workspaceName}. You&apos;ll see your shifts, clock in and out, and chat with the team in Matchbase. Your employer sees your name and contact
          details.
        </p>
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await joinWorkspaceInvite(token);
              if (!res.ok) {
                toast.error(res.error);
                return;
              }
              toast.success(`Welcome to ${workspaceName}.`);
              router.push(`/candidate/employee?employment=${encodeURIComponent(res.data!.employmentId)}`);
              router.refresh();
            })
          }
        >
          {pending ? "Joining…" : `Join ${workspaceName}`}
        </Button>
      </div>
    );
  }

  if (confirmDecline) {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium">Are you sure you want to decline this invitation?</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="danger"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await declineWorkspaceInvite(token);
                if (!res.ok) toast.error(res.error);
                else {
                  toast.success("Invitation declined.");
                  router.refresh();
                }
              })
            }
          >
            Yes
          </Button>
          <Button variant="secondary" onClick={() => setConfirmDecline(false)}>
            No
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await markWorkspaceInviteAccepted(token);
              if (!res.ok) {
                toast.error(res.error);
                return;
              }
              if (!signedIn) {
                router.push(`/signup?next=${encodeURIComponent(next)}`);
                return;
              }
              router.refresh();
            })
          }
        >
          Accept
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setConfirmDecline(true)}>
          Decline
        </Button>
      </div>
    </div>
  );
}
