import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";
import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, Download, Inbox, MessageSquareText, Timer, UserCheck } from "lucide-react";
import { FunnelChart, SourceChart, VolumeChart } from "@/components/analytics/charts";
import { Kpi, StackedOutcomeBar } from "@/components/employer/kpi";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { UrlSelect } from "@/components/ui/url-filters";
import { DEFAULT_PLANS, hasFeature } from "@/lib/billing/plans";
import { formatNumber } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { analyticsData } from "@/server/queries/analytics";

export const metadata: Metadata = { title: "Analytics" };

const PERIODS = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
];

const hours = (h: number | null) => (h === null ? "—" : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`);
const rate = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

export default async function AnalyticsPage({ searchParams }: PageProps<"/employer/analytics">) {
  if (isLiveData()) return <LiveUnavailable feature="Analytics" backHref="/employer/dashboard" backLabel="Go back" />;
  const sp = await searchParams;
  const ctx = await requireEmployer();
  if (!ctx.can("analytics:view")) return <NoAccess description="Your role can't view analytics." />;
  const basic = hasFeature(ctx.plan, "basic_analytics", dataMode() === "supabase" ? DEFAULT_PLANS : db().plans);
  if (!basic.allowed) return <UpgradePrompt feature="Analytics" reason={basic.reason} canManageBilling={ctx.can("billing:manage")} />;
  const advanced = ctx.hasFeature("advanced_analytics");

  const days = Number(PERIODS.find((p) => p.value === sp.days)?.value ?? 90);
  const jobId = typeof sp.job === "string" && sp.job ? sp.job : undefined;
  const d = analyticsData(ctx, { days, jobId });
  const t = d.totals;
  const exportHref = `/employer/analytics/export?days=${days}${jobId ? `&job=${jobId}` : ""}`;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="What's moving"
        description="Volume, quality, and speed across your pipeline. Your data only — not benchmarks or predictions."
        actions={
          <>
            <UrlSelect param="job" label="Filter by job" value={jobId ?? ""} options={[{ value: "", label: "All jobs" }, ...d.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="w-56" />
            <UrlSelect param="days" label="Time period" value={String(days)} options={PERIODS} className="w-40" />
            {ctx.can("export:run") ? (
              <a href={exportHref} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium shadow-xs hover:bg-surface-subtle">
                <Download className="size-4" aria-hidden /> Export CSV
              </a>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Applications" value={formatNumber(t.applications)} icon={Inbox} />
        <Kpi label="Meet essentials" value={rate(t.meetsRate)} icon={CircleCheck} tone="intelligence" hint="Share of applications in the period" />
        <Kpi label="Median time to first review" value={hours(t.medianHoursToReview)} icon={Timer} tone="neutral" />
        <Kpi
          label="Clarification response rate"
          value={rate(t.clarificationResponseRate)}
          icon={MessageSquareText}
          tone="warning"
          hint={`${formatNumber(t.clarificationsSent)} questions sent · median reply ${hours(t.medianHoursToAnswer)}`}
        />
        <Kpi label="Hired" value={formatNumber(t.hired)} icon={UserCheck} tone="positive" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Applications over time</CardTitle>
            <CardDescription>{d.bucketDays === 7 ? "Weekly" : "Daily"} volume and how many meet essential requirements.</CardDescription>
          </CardHeader>
          <CardContent>
            <VolumeChart data={d.volume} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Sources</CardTitle>
            <CardDescription>Where applications came from, and how many meet essentials.</CardDescription>
          </CardHeader>
          <CardContent>
            <SourceChart data={d.sources} />
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Essential requirements outcome</CardTitle>
            <CardDescription>Missing information is not counted as a failure.</CardDescription>
          </CardHeader>
          <CardContent>
            <StackedOutcomeBar counts={{ meets: d.outcomes.meets, insufficient: d.outcomes.insufficient_info, needsReview: d.outcomes.needs_review, doesNotMeet: d.outcomes.does_not_meet }} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Missing Information Autopilot</CardTitle>
            <CardDescription>Questions sent in the period and what happened.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {d.clarificationStatus.map((s) => (
                <Badge key={s.status} tone={s.status === "answered" ? "positive" : s.status === "pending" ? "warning" : "neutral"}>
                  {s.status} {formatNumber(s.count)}
                </Badge>
              ))}
            </div>
            <p className="text-sm">
              <span className="font-semibold tabular-nums">{formatNumber(t.resolvedToMeets)}</span> applications moved from <em>missing information</em> to <em>meets essentials</em> after the
              candidate answered.
            </p>
          </CardContent>
        </Card>
      </div>

      {advanced ? (
        <div className="mt-6 grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Pipeline funnel</CardTitle>
              <CardDescription>Applications from the period that reached each stage (square-root scale).</CardDescription>
            </CardHeader>
            <CardContent>
              <FunnelChart data={d.funnel} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Requirements holding candidates back</CardTitle>
              <CardDescription>Across current applicants. Use the simulator to test changes.</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <Table>
                <THead>
                  <TR>
                    <TH className="pl-5">Requirement</TH>
                    <TH className="text-right">Not met</TH>
                    <TH className="text-right">Unknown</TH>
                    <TH className="pr-5 text-right">Only blocker</TH>
                  </TR>
                </THead>
                <TBody>
                  {d.blockers.map((b) => (
                    <TR key={`${b.job}-${b.requirementId}`}>
                      <TD className="pl-5">
                        <p className="text-sm">{b.label}</p>
                        <p className="text-xs text-muted-foreground">{b.job}</p>
                      </TD>
                      <TD className="text-right tabular-nums">{formatNumber(b.notMet)}</TD>
                      <TD className="text-right tabular-nums">{formatNumber(b.unknown)}</TD>
                      <TD className="pr-5 text-right tabular-nums">{formatNumber(b.soleBlocker)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card className="mt-6 border-dashed">
          <CardContent className="py-5 text-sm text-muted-foreground">
            Pipeline funnel and requirement analysis are part of advanced analytics on the Business plan.{" "}
            {ctx.can("billing:manage") ? (
              <Link href="/employer/billing" className="text-primary hover:underline">
                Compare plans
              </Link>
            ) : null}
          </CardContent>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>By job</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          <Table>
            <THead>
              <TR>
                <TH className="pl-5">Job</TH>
                <TH className="text-right">Applications</TH>
                <TH className="text-right">Meet essentials</TH>
                <TH className="text-right">Shortlisted or later</TH>
                <TH className="pr-5 text-right">Hired</TH>
              </TR>
            </THead>
            <TBody>
              {d.perJob.map((j) => (
                <TR key={j.jobId}>
                  <TD className="pl-5">
                    <Link href={`/employer/jobs/${j.jobId}`} className="text-sm hover:text-primary hover:underline">
                      {j.title}
                    </Link>
                  </TD>
                  <TD className="text-right tabular-nums">{formatNumber(j.applications)}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(j.meets)}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(j.shortlisted)}</TD>
                  <TD className="pr-5 text-right tabular-nums">{formatNumber(j.hired)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
