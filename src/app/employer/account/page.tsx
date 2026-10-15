import type { Metadata } from "next";
import { PasscodeForm } from "@/components/access/passcode-prompt";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { describeLocations } from "@/lib/access/member-access";
import { PERMISSION_GROUPS, PERMISSION_LABELS } from "@/lib/access/permissions";
import { formatDate } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const ctx = await requireEmployer();
  const { access, member } = ctx;

  return (
    <>
      <PageHeader title="My account" description={`Your access and personal passcode for ${ctx.org.name}.`} />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Personal passcode</CardTitle>
            <CardDescription>
              {member.passcodeHash
                ? `You set your passcode${member.passcodeUpdatedAt ? ` on ${formatDate(member.passcodeUpdatedAt)}` : ""}. You'll be asked for it before opening billing, team or settings. Change it here with your account password.`
                : "You don't have a passcode yet. Create one to open billing, team or settings."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PasscodeForm submitLabel={member.passcodeHash ? "Change passcode" : "Create passcode"} />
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
