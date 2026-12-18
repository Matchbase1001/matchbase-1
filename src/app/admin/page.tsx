import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";
import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate, formatNumber, isWithinPast, relativeTime } from "@/lib/utils";
import { requirePlatformAdmin } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { premiumAdminStats } from "@/server/premium/access";

export const metadata: Metadata = { title: "Platform overview" };

/**
 * Operational overview for platform administrators. Aggregates only: no
 * candidate names, contact details, applications or documents. Access to an
 * organisation's candidate data would require that organisation to grant a
 * time-limited support session, which isn't implemented in this build.
 */
export default async function AdminPage() {
  if (isLiveData()) return <LiveUnavailable feature="The platform overview" backHref="/admin-portal" backLabel="Open the admin portal" />;
  await requirePlatformAdmin();
  const state = db();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const profiles = state.candidates.filter((c) => !c.applicantOnly);

  const totals = [
    { label: "Organisations", value: state.organisations.length },
    { label: "Employer users", value: new Set(state.members.map((m) => m.userId)).size },
    { label: "Candidate profiles", value: profiles.length },
    { label: "Marketplace opt-ins", value: profiles.filter((c) => c.marketplace.discoverable && !c.marketplace.paused).length },
    { label: "Open jobs", value: state.jobs.filter((j) => j.status === "open").length },
    { label: "Applications this month", value: state.applications.filter((a) => Date.parse(a.appliedAt) >= monthStart).length },
  ];

  const orgs = state.organisations.map((o) => {
    const sub = state.subscriptions.find((s) => s.orgId === o.id);
    return {
      o,
      sub,
      members: state.members.filter((m) => m.orgId === o.id).length,
      openJobs: state.jobs.filter((j) => j.orgId === o.id && j.status === "open").length,
      monthApps: state.applications.filter((a) => a.orgId === o.id && Date.parse(a.appliedAt) >= monthStart).length,
    };
  });

  const premium = await premiumAdminStats();
  const pendingReviews = state.organisations.filter((o) => verificationStatus(o) === "pending_review").length;
  const events = state.auditLogs.slice(0, 25);
  const orgName = new Map(state.organisations.map((o) => [o.id, o.name]));

  return (
    <>
      <PageHeader title="Platform overview" description="Aggregated operational data. Candidate details aren't available to platform administrators by default." />
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {totals.map((t) => (
          <Card key={t.label}>
            <CardContent className="py-4">
              <p className="text-xs text-muted-foreground">{t.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(t.value)}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Matchbase Premium</CardTitle>
          <CardDescription>Counts only. Candidate names are not shown.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-4">
          <p>
            <span className="text-muted-foreground">Active</span>
            <br />
            {premium.active}
          </p>
          <p>
            <span className="text-muted-foreground">Cancelled or expired</span>
            <br />
            {premium.canceled}
          </p>
          <p>
            <span className="text-muted-foreground">Past due</span>
            <br />
            {premium.pastDue}
          </p>
          <p>
            <span className="text-muted-foreground">Open invoices</span>
            <br />
            {premium.failedInvoices}
          </p>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Organisations</CardTitle>
          <Link href="/admin/businesses" className="text-sm font-medium text-primary hover:underline">
            Review businesses{pendingReviews ? ` (${pendingReviews} waiting)` : ""}
          </Link>
        </CardHeader>
        <CardContent className="overflow-x-auto px-0 pb-2">
          <Table>
            <THead>
              <TR>
                <TH className="pl-5">Organisation</TH>
                <TH>Business</TH>
                <TH>Plan</TH>
                <TH>Billing</TH>
                <TH className="text-right">Members</TH>
                <TH className="text-right">Open jobs</TH>
                <TH className="text-right">Applications this month</TH>
                <TH className="pr-5">Created</TH>
              </TR>
            </THead>
            <TBody>
              {orgs.map(({ o, sub, members, openJobs, monthApps }) => (
                <TR key={o.id}>
                  <TD className="pl-5">
                    <p className="text-sm font-medium">{o.name}</p>
                    <p className="text-xs text-muted-foreground">{o.industry}</p>
                  </TD>
                  <TD>
                    <Badge tone={VERIFICATION_LABELS[verificationStatus(o)].tone}>{VERIFICATION_LABELS[verificationStatus(o)].label}</Badge>
                  </TD>
                  <TD className="text-[13px] capitalize">{sub?.planId ?? o.planId}</TD>
                  <TD>
                    {sub ? (
                      <Badge tone={sub.status === "active" ? "positive" : sub.status === "past_due" ? "warning" : "neutral"}>
                        {sub.status.replace("_", " ")}
                        {sub.provider === "stripe" ? " · Stripe" : ""}
                      </Badge>
                    ) : (
                      <Badge>none</Badge>
                    )}
                  </TD>
                  <TD className="text-right text-[13px] tabular-nums">{members}</TD>
                  <TD className="text-right text-[13px] tabular-nums">{openJobs}</TD>
                  <TD className="text-right text-[13px] tabular-nums">{formatNumber(monthApps)}</TD>
                  <TD className="pr-5 text-[13px] text-muted-foreground">{formatDate(o.createdAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>Event types only. Details are omitted because they can contain personal information.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <ul className="divide-y divide-border">
              {events.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
                  <span className="font-mono text-xs">{e.action}</span>
                  <span className="truncate text-muted-foreground">{e.orgId ? orgName.get(e.orgId) : "Platform"}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(e.at)}</span>
                </li>
              ))}
              {events.length === 0 ? <li className="px-5 py-3 text-sm text-muted-foreground">No activity yet.</li> : null}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-intelligence" aria-hidden /> Data access
            </CardTitle>
            <CardDescription>Candidate data accessed by employers in the last 30 days, by purpose.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(["application_review", "marketplace_profile_view", "export"] as const).map((p) => {
              const n = state.dataAccessLogs.filter((l) => l.purpose === p && isWithinPast(l.at, 30 * 86_400_000)).length;
              return (
                <div key={p} className="flex justify-between">
                  <span>{{ application_review: "Application review", marketplace_profile_view: "Marketplace profile views", export: "Exports" }[p]}</span>
                  <span className="text-muted-foreground tabular-nums">{formatNumber(n)}</span>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
