import type { Metadata } from "next";
import { env } from "@/config/env";
import { ResetDemoButton, SettingsForm } from "@/components/settings/settings-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NoAccess, PageHeader } from "@/components/ui/misc";
import type { OrgSettingsInput } from "@/server/actions/settings";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireEmployer();
  if (!ctx.can("settings:manage")) return <NoAccess description="Only organisation owners and administrators can change organisation settings." />;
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

  return (
    <>
      <PageHeader title="Settings" description="Organisation-wide defaults. Changes are recorded in the audit log." />
      <div className="max-w-4xl space-y-6">
        <SettingsForm initial={initial} stages={s.pipelineStages} timezones={timezones} autopilotAvailable={ctx.hasFeature("clarification_autopilot")} />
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
