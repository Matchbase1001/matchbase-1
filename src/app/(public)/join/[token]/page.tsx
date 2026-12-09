import type { Metadata } from "next";
import Link from "next/link";
import { JoinForm } from "@/components/team/join-form";
import { OAuthButtons, OrDivider } from "@/components/auth/oauth-buttons";
import { readPendingSignup } from "@/server/auth/oauth-signup";
import { displayedSignInOptions, PROVIDER_LABELS } from "@/server/auth/oidc";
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
  const pending = mode === "create" ? await readPendingSignup() : null;
  const providerJoin = pending?.email === inv.email ? { label: PROVIDER_LABELS[pending.provider], name: pending.name ?? "" } : undefined;
  const joinPath = `/join/${token}`;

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
            <div className="space-y-4">
              <p className="text-sm">
                An account already exists for this email.{" "}
                <Link href={`/employers/login?next=${encodeURIComponent(joinPath)}`} className="font-medium text-primary hover:underline">
                  Sign in to accept
                </Link>
                .
              </p>
              <OAuthButtons options={displayedSignInOptions()} next={joinPath} site="employer" />
            </div>
          ) : mode === "wrong_account" ? (
            <p className="text-sm text-muted-foreground">
              You&apos;re signed in as {session!.user.email}. This invitation is for {inv.email}. Sign out and sign in with the invited email to accept.
            </p>
          ) : providerJoin ? (
            <JoinForm token={token} mode="provider" provider={providerJoin} />
          ) : (
            <div className="space-y-4">
              {pending ? (
                <p role="alert" className="text-sm text-danger-fg">
                  You signed in as {pending.email}, but this invitation is for {inv.email}. Continue with the account that uses {inv.email}, or create a password below.
                </p>
              ) : null}
              <OAuthButtons options={displayedSignInOptions()} next={joinPath} site="employer" />
              <OrDivider label="or create a password" />
              <JoinForm token={token} mode={mode} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
