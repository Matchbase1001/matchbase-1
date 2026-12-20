import type { Metadata } from "next";
import { Download } from "lucide-react";
import { DeletionRequestButton, HideOrgButton } from "@/components/candidate/candidate-actions";
import { ConsentSwitch, MarketplaceControls } from "@/components/candidate/privacy-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { MeSectionSubnav } from "@/components/shell/me-section-subnav";
import { formatDate, formatDateTime } from "@/lib/utils";
import type { ConsentType } from "@/lib/domain/types";
import { requireCandidate } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { candidateHasPendingDeletion } from "@/server/profile/save-candidate";
import { listPublicJobs } from "@/server/queries/hiring-data";
import { serviceClient, userClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Privacy" };

const CONSENT_LABELS: Record<ConsentType, string> = {
  marketplace_discovery: "Marketplace discovery",
  application_processing: "Application processing",
  marketing_email: "Product emails",
  clarification_messages: "Follow-up questions",
};

const PURPOSE_LABELS = { marketplace_profile_view: "Viewed your marketplace preview", application_review: "Reviewed your application", export: "Exported application data" } as const;

export default async function PrivacyPage() {
  const { candidate: c, user } = await requireCandidate();
  const latest = (t: ConsentType) => [...c.consents].reverse().find((x) => x.type === t);
  const live = dataMode() === "supabase";
  const state = live ? null : db();
  const liveAccess = live
    ? ((await serviceClient().from("data_access_logs").select("id, org_id, purpose, at").eq("candidate_id", c.id).order("at", { ascending: false }).limit(25)).data ?? []).map((row) => {
        const log = row as { id: string; org_id: string; purpose: keyof typeof PURPOSE_LABELS; at: string };
        return { id: String(log.id), orgId: String(log.org_id), purpose: log.purpose, at: String(log.at), candidateId: c.id };
      })
    : [];
  const liveJobs = live ? await listPublicJobs() : [];
  const liveAppRows = live ? ((await (await userClient()).from("applications").select("org_id").eq("candidate_id", c.id)).data ?? []) : [];
  const liveOrgNames = new Map(liveJobs.map((row) => [row.job.orgId, row.orgName]));
  const orgName = (id: string) => state?.organisations.find((o) => o.id === id)?.name ?? liveOrgNames.get(id) ?? "An employer";
  const access = state
    ? state.dataAccessLogs
        .filter((l) => l.candidateId === c.id)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 25)
    : liveAccess;
  const appliedOrgs = new Set(state ? state.applications.filter((a) => a.candidateId === c.id).map((a) => a.orgId) : liveAppRows.map((row) => String((row as { org_id: string }).org_id)));
  const listedOrgs = state
    ? state.organisations.filter((o) => state.jobs.some((j) => j.orgId === o.id && j.marketplaceVisible) || c.marketplace.hiddenOrgIds.includes(o.id))
    : [...new Map([...liveJobs.map((row) => [row.job.orgId, { id: row.job.orgId, name: row.orgName }] as const), ...c.marketplace.hiddenOrgIds.map((id) => [id, { id, name: liveOrgNames.get(id) ?? "An employer" }] as const)]).values()];
  const pendingDeletion = state
    ? state.deletionRequests.some((r) => r.userId === user.id && r.status === "pending")
    : await candidateHasPendingDeletion(user.id);

  return (
    <>
      <MeSectionSubnav className="lg:hidden" />
      <PageHeader
        eyebrow="Me"
        title="You're in control"
        description="Decide who can find you and what they see before you apply."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Marketplace visibility</CardTitle>
            <CardDescription>Off by default. Nothing is shared unless you turn it on.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <MarketplaceControls discoverable={c.marketplace.discoverable} paused={c.marketplace.paused} />
            <div className="rounded-lg bg-surface-subtle p-3 text-[13px]">
              <p className="font-medium">What employers see in a preview</p>
              <p className="mt-1 text-muted-foreground">
                Headline, skills, years of experience, qualifications, region and availability summary. Your name, email, phone and exact location are only shared with employers you apply to.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Communication</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <ConsentSwitch
              type="clarification_messages"
              granted={latest("clarification_messages")?.granted ?? c.notificationPrefs.clarificationRequests}
              title="Follow-up questions from employers"
              description="Short questions about applications you've made, instead of employers guessing. Turning this off won't count against you."
            />
            <ConsentSwitch
              type="marketing_email"
              granted={latest("marketing_email")?.granted ?? false}
              title="Product emails"
              description="Occasional tips and product news. Email delivery isn't configured in this environment."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Hide from specific employers</CardTitle>
            <CardDescription>Hidden employers can&apos;t see your preview or invite you, and their jobs won&apos;t be recommended.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {listedOrgs.map((o) => {
                const hidden = c.marketplace.hiddenOrgIds.includes(o.id);
                return (
                  <li key={o.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <span>
                      {o.name}
                      {appliedOrgs.has(o.id) ? <span className="ml-2 text-xs text-muted-foreground">You applied here</span> : null}
                      {hidden ? (
                        <Badge tone="neutral" className="ml-2">
                          Hidden
                        </Badge>
                      ) : null}
                    </span>
                    <HideOrgButton orgId={o.id} hidden={hidden} orgName={o.name} />
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Who accessed your information</CardTitle>
            <CardDescription>Every employer view of your marketplace preview or application is logged.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {access.length ? (
              <ul className="divide-y divide-border">
                {access.map((l) => (
                  <li key={l.id} className="flex justify-between gap-3 px-5 py-2.5 text-sm">
                    <span>
                      {orgName(l.orgId)}
                      <span className="block text-xs text-muted-foreground">{PURPOSE_LABELS[l.purpose]}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(l.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-5 text-sm text-muted-foreground">No access recorded yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Consent history</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {[...c.consents].reverse().map((e) => (
                <li key={e.id} className="flex justify-between gap-3 px-5 py-2.5 text-sm">
                  <span>
                    {CONSENT_LABELS[e.type]} <Badge tone={e.granted ? "positive" : "neutral"}>{e.granted ? "Given" : "Withdrawn"}</Badge>
                    <span className="block text-xs text-muted-foreground">{e.context}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{formatDate(e.at)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your data</CardTitle>
            <CardDescription>Download everything we hold about you, or ask us to delete your account.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-4">
            <Button asChild variant="secondary">
              <a href="/candidate/privacy/export" download>
                <Download /> Download my data (JSON)
              </a>
            </Button>
            <DeletionRequestButton pendingRequest={pendingDeletion} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
