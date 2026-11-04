import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ShieldCheck } from "lucide-react";
import { env } from "@/config/env";
import { LockNowButton } from "@/components/access/passcode-prompt";
import { sensitiveAreaBlock } from "@/components/access/sensitive-area-gate";
import { ResetDemoButton, SettingsForm } from "@/components/settings/settings-form";
import { WorkplaceLocationsCard } from "@/components/settings/workplace-locations";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, PageHeader } from "@/components/ui/misc";
import { resolveAccess } from "@/lib/access/member-access";
import { formatAbn } from "@/lib/abn/format";
import { FULLY_VERIFY_HREF, VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { formatDate } from "@/lib/utils";
import type { OrgSettingsInput } from "@/server/actions/settings";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireEmployer();
  const blocked = await sensitiveAreaBlock(ctx, "settings", "Only people whose permission set includes organisation settings can change them.");
  if (blocked) return blocked;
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
  const canReset = env.APP_DATA_MODE === "demo" && ctx.org.isDemo && ctx.member.role === "owner";

  const verification = ctx.org.verification;
  const status = VERIFICATION_LABELS[verificationStatus(ctx.org)];

  const state = db();
  const representatives = state.members
    .filter((m) => m.orgId === ctx.org.id)
    .map((m) => ({ m, access: resolveAccess(m, state.permissionSets), user: state.users.find((u) => u.id === m.userId) }))
    .filter((r) => r.access.authorisedRepresentative);

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Company settings"
        description="Defaults that shape hiring across your organisation. Every change is recorded in the audit log."
        actions={<LockNowButton />}
      />
      <div className="max-w-4xl space-y-6">
        <SettingsForm initial={initial} stages={s.pipelineStages} timezones={timezones} autopilotAvailable={ctx.hasFeature("clarification_autopilot")} />

        <WorkplaceLocationsCard workplaces={ctx.org.workplaces ?? []} />

        <Card id="business">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="size-4 text-primary" aria-hidden /> Business details
              </CardTitle>
              <CardDescription className="mt-1">{status.description}</CardDescription>
            </div>
            <Badge tone={status.tone} data-testid="business-status">
              {status.label}
            </Badge>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">Name shown on jobs</dt>
              <dd className="font-medium">{ctx.org.name}</dd>
              <dt className="text-muted-foreground">Legal name</dt>
              <dd>{ctx.org.legalName ?? "Not recorded"}</dd>
              {ctx.org.tradingName ? (
                <>
                  <dt className="text-muted-foreground">Trading name</dt>
                  <dd>{ctx.org.tradingName}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">ABN</dt>
              <dd className="font-mono">{ctx.org.abn ? formatAbn(ctx.org.abn) : (verification?.checkedAbn ? `${formatAbn(verification.checkedAbn)} (not confirmed)` : "Not recorded")}</dd>
              <dt className="text-muted-foreground">Workplaces</dt>
              <dd>
                {ctx.org.workplaces?.length ? ctx.org.workplaces.map((w) => w.label).join(", ") : "None added"}{" "}
                <Link href="/employer/settings#locations" className="text-primary hover:underline">
                  Manage locations
                </Link>
              </dd>
              {verification ? (
                <>
                  <dt className="text-muted-foreground">Last checked</dt>
                  <dd>
                    {formatDate(verification.checkedAt)} · {verification.source === "abr" ? "Australian Business Register" : "Matchbase review"}
                    {verification.reason ? <span className="block text-xs text-muted-foreground">{verification.reason}</span> : null}
                  </dd>
                </>
              ) : null}
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {verificationStatus(ctx.org) !== "business_verified" ? (
                <Button asChild size="sm">
                  <Link href={FULLY_VERIFY_HREF}>Fully verify your account</Link>
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">To change your ABN or legal name, contact Matchbase Support from an authorised representative.</p>
            </div>
          </CardContent>
        </Card>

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

        {canReset ? (
          <Card>
            <CardHeader>
              <CardTitle>Demo data</CardTitle>
              <CardDescription>This workspace runs on local demo data. Resetting restores the seeded organisations, jobs and candidates so the demo walkthrough can be run again.</CardDescription>
            </CardHeader>
            <CardContent>
              <ResetDemoButton />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
