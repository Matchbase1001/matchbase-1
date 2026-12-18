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
import { dataMode } from "@/server/db/mode";
import { findUserIdByEmail, getPendingInvitation } from "@/server/db/team-store";

export const metadata: Metadata = { title: "Join your team", referrer: "no-referrer", robots: { index: false } };

export default async function JoinPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const id = verifyToken("org-invite", token);
  const inv = id ? await getPendingInvitation(id) : null;
  const org = inv ? { name: inv.orgName } : undefined;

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

  const accessName = inv.role === "owner" ? "account owner" : (inv.accessName ?? ORG_ROLE_LABELS[inv.role]);
  const session = await getSessionUser();
  const existing = !!(await findUserIdByEmail(inv.email));
  const live = dataMode() !== "demo";
  // Live accounts are created through the normal signup (with email verification), then join here.
  const mode = session ? (session.user.email.toLowerCase() === inv.email.toLowerCase() ? "accept" : "wrong_account") : existing || live ? "sign_in" : "create";
  const pending = mode === "create" ? await readPendingSignup() : null;
  const providerJoin = pending?.email === inv.email ? { label: PROVIDER_LABELS[pending.provider], name: pending.name ?? "" } : undefined;
  const joinPath = `/join/${token}`;

  return (
    <div className="mx-auto max-w-md py-12">
      <Card>
        <CardHeader>
          <CardTitle>Join {org.name}</CardTitle>
          <CardDescription>
            {inv.invitedByName} invited <span className="font-medium text-foreground">{inv.email}</span> to join with {accessName} access.
            {inv.passcodeHash ? " They'll give you your 4-digit personal passcode separately." : " You'll create a personal passcode the first time you open a protected area."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mode === "sign_in" ? (
            <div className="space-y-4">
              <p className="text-sm">
                {existing ? "An account already exists for this email." : `Create a Matchbase account with ${inv.email}, then open this link again.`}{" "}
                <Link href={`/employers/login?next=${encodeURIComponent(joinPath)}`} className="font-medium text-primary hover:underline">
                  Sign in to accept
                </Link>
                {existing ? null : (
                  <>
                    {" or "}
                    <Link href={`/signup?next=${encodeURIComponent(joinPath)}`} className="font-medium text-primary hover:underline">
                      create your account
                    </Link>
                  </>
                )}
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
