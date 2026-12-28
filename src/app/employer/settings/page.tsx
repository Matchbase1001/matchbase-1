import type { Metadata } from "next";
import { DeleteAccountCard } from "@/components/account/delete-account-card";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { SettingsForm } from "@/components/settings/settings-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, NoAccess, PageHeader } from "@/components/ui/misc";
import { resolveAccess } from "@/lib/access/member-access";
import type { OrgSettingsInput } from "@/server/actions/settings";
import { requireEmployer } from "@/server/auth/session";
import { loadTeam } from "@/server/db/team-store";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireEmployer();
  if (!ctx.can("settings:manage")) return <NoAccess description="Only people whose permission set includes organisation settings can change them." />;
  const s = ctx.org.settings;
  const initial: OrgSettingsInput = {
    name: ctx.org.name,
    timezone: s.timezone,
    defaultCurrency: s.defaultCurrency as OrgSettingsInput["defaultCurrency"],
    clarificationAutopilot: s.clarificationAutopilot,
    clarificationResponseDays: s.clarificationResponseDays,
    sensitiveStages: s.pipelineStages.filter((p) => p.sensitive).map((p) => p.id),
  };
  const timezones = Intl.supportedValuesOf("timeZone");
  if (!timezones.includes(s.timezone)) timezones.unshift(s.timezone);

  const team = await loadTeam(ctx.org.id);
  const representatives = team.members.map((m) => ({ m, access: resolveAccess(m, team.permissionSets), user: team.people.get(m.userId) })).filter((r) => r.access.authorisedRepresentative);

  return (
    <>
      <PageHeader eyebrow="Organisation" title="Company settings" description="Defaults that shape hiring across your organisation. Every change is recorded in the audit log." />
      <div className="max-w-4xl space-y-6">
        <SettingsForm initial={initial} stages={s.pipelineStages} timezones={timezones} autopilotAvailable={ctx.hasFeature("clarification_autopilot")} />

        <Card id="security">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-primary" aria-hidden /> Security
              </CardTitle>
              <CardDescription className="mt-1">
                Authorised representatives can contact Matchbase Support on behalf of {ctx.org.name}. Support will only discuss the account with these people and will ask for their personal passcode.
              </CardDescription>
            </div>
            {ctx.can("team:manage") ? (
              <Link href="/employer/team" className="text-sm font-medium text-primary hover:underline">
                Edit authorised representatives
              </Link>
            ) : null}
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <ul className="divide-y divide-border" aria-label="Authorised representatives">
              {representatives.map(({ m, access, user }) => {
                const missing = !access.isOwner && (!m.phone || !m.legalName);
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <Avatar name={user?.name ?? "Unknown"} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{m.legalName ?? user?.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {user?.email}
                        {m.phone ? ` · ${m.phone}` : ""}
                      </p>
                    </div>
                    <Badge tone={access.isOwner ? "navy" : "primary"}>{access.label}</Badge>
                    {missing ? <Badge tone="warning">Missing phone or legal name</Badge> : null}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
        <DeleteAccountCard />
      </div>
    </>
  );
}
