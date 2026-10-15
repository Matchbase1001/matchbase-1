import type { Metadata } from "next";
import Link from "next/link";
import { JoinForm } from "@/components/team/join-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ORG_ROLE_LABELS } from "@/lib/domain/labels";
import { getSessionUser } from "@/server/auth/session";
import { verifyToken } from "@/server/auth/tokens";
import { db } from "@/server/demo/store";
import { userName } from "@/server/queries/employer";

export const metadata: Metadata = { title: "Join your team", referrer: "no-referrer", robots: { index: false } };

export default async function JoinPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const id = verifyToken("org-invite", token);
  const state = db();
  const inv = id ? state.orgInvitations.find((i) => i.id === id && i.status === "pending") : undefined;
  const org = inv ? state.organisations.find((o) => o.id === inv.orgId) : undefined;

  if (!inv || !org) {
    return (
      <div className="mx-auto max-w-md py-16">
        <Card>
          <CardHeader>
            <CardTitle>This invitation isn&apos;t valid</CardTitle>
            <CardDescription>It may have expired, been revoked or already been used. Ask your team for a new link.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const accessName = inv.role === "owner" ? "account owner" : (state.permissionSets.find((s) => s.id === inv.permissionSetId)?.name ?? ORG_ROLE_LABELS[inv.role]);
  const session = await getSessionUser();
  const existing = state.users.some((u) => u.email.toLowerCase() === inv.email);
  const mode = session ? (session.user.email.toLowerCase() === inv.email ? "accept" : "wrong_account") : existing ? "sign_in" : "create";

  return (
    <div className="mx-auto max-w-md py-12">
      <Card>
        <CardHeader>
          <CardTitle>Join {org.name}</CardTitle>
          <CardDescription>
            {userName(inv.invitedBy)} invited <span className="font-medium text-foreground">{inv.email}</span> to join with {accessName} access.
            {inv.passcodeHash ? " They'll give you your 4-digit personal passcode separately." : " You'll create a personal passcode the first time you open a protected area."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mode === "sign_in" ? (
            <p className="text-sm">
              An account already exists for this email.{" "}
              <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} className="font-medium text-primary hover:underline">
                Sign in to accept
              </Link>
              .
            </p>
          ) : mode === "wrong_account" ? (
            <p className="text-sm text-muted-foreground">
              You&apos;re signed in as {session!.user.email}. This invitation is for {inv.email}. Sign out and sign in with the invited email to accept.
            </p>
          ) : (
            <JoinForm token={token} mode={mode} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
