import type { Metadata } from "next";
import { PasscodeForm } from "@/components/access/passcode-prompt";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { describeLocations } from "@/lib/access/member-access";
import { PERMISSION_GROUPS, PERMISSION_LABELS } from "@/lib/access/permissions";
import { formatDate } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { passwordlessPropsFor } from "@/components/access/sensitive-area-gate";
import { identitiesFor } from "@/server/auth/oauth-accounts";
import { PROVIDER_LABELS } from "@/server/auth/oidc";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "My account" };

const REAUTH_ERRORS: Record<string, string> = {
  wrong_account: "That Google or Apple account isn't the one linked to you. Use the account you sign in with.",
  cancelled: "Confirmation was cancelled. Try again when you're ready.",
};

export default async function AccountPage({ searchParams }: PageProps<"/employer/account">) {
  const sp = await searchParams;
  const ctx = await requireEmployer();
  const { access, member } = ctx;
  const passwordless = await passwordlessPropsFor(ctx, "/employer/account");
  const methods = identitiesFor(db(), ctx.user.id);
  const reauthError =
    typeof sp.reauth === "string" ? (Object.hasOwn(REAUTH_ERRORS, sp.reauth) ? REAUTH_ERRORS[sp.reauth] : "We couldn't confirm it's you. Please try again.") : undefined;

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Your access"
        description={`Passcode, permissions, and sign-in for ${ctx.org.name}.`}
      />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Personal passcode</CardTitle>
            <CardDescription>
              {member.passcodeHash
                ? `You set your passcode${member.passcodeUpdatedAt ? ` on ${formatDate(member.passcodeUpdatedAt)}` : ""}. You'll be asked for it before opening billing, team or settings. Change it here${passwordless ? "" : " with your account password"}.`
                : "You don't have a passcode yet. Create one to open billing, team or settings."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {reauthError ? (
              <p role="alert" className="text-sm text-danger-fg">
                {reauthError}
              </p>
            ) : null}
            <PasscodeForm submitLabel={member.passcodeHash ? "Change passcode" : "Create passcode"} passwordless={passwordless} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sign-in methods</CardTitle>
            <CardDescription>How you sign in to Matchbase as {ctx.user.email}.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm" data-testid="sign-in-methods">
              {!passwordless ? (
                <li className="flex items-center justify-between gap-2">
                  <span>Email and password</span>
                  <Badge tone="neutral">Password set</Badge>
                </li>
              ) : null}
              {methods.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <span>
                    {PROVIDER_LABELS[m.provider]}
                    {m.email ? <span className="text-muted-foreground"> · {m.email}</span> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">Last used {formatDate(m.lastUsedAt)}</span>
                </li>
              ))}
            </ul>
            {methods.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">Sign in with Google or Apple using {ctx.user.email} and it links to this account automatically.</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your access</CardTitle>
            <CardDescription>Set by your team managers. Ask them if you need more access.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Permission set</dt>
              <dd>
                <Badge tone={access.isOwner ? "navy" : "primary"}>{access.label}</Badge>
              </dd>
              <dt className="text-muted-foreground">Locations</dt>
              <dd>{describeLocations(access.locations)}</dd>
              <dt className="text-muted-foreground">Jobs</dt>
              <dd>{access.assignedJobsOnly ? "Only jobs you're assigned to or create" : "All jobs in your locations"}</dd>
              <dt className="text-muted-foreground">Authorised representative</dt>
              <dd>{access.authorisedRepresentative ? "Yes, you can contact Matchbase Support for the business" : "No"}</dd>
            </dl>
            <div className="space-y-2">
              {PERMISSION_GROUPS.map((g) => {
                const has = g.permissions.filter((p) => access.permissions.includes(p));
                if (!has.length) return null;
                return (
                  <div key={g.label}>
                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.label}</p>
                    <p className="text-[13px]">{has.map((p) => PERMISSION_LABELS[p]).join(" · ")}</p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
