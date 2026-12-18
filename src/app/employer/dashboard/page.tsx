import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CalendarDays, CircleCheck, CircleDashed, Inbox, MessageSquareText, Plus, Timer } from "lucide-react";
import { FunnelBars, Kpi, StackedOutcomeBar } from "@/components/employer/kpi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/url-filters";
import { PulseStep, SidebarHero, SurfaceSection } from "@/components/shell/app-page";
import { canPublishPublicly, FULLY_VERIFY_HREF, VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import type { ApplicationSource } from "@/lib/domain/types";
import { formatDateTime, formatNumber, pct, relativeTime } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { candidateName as demoCandidateName, dashboardData, userName as demoUserName } from "@/server/queries/employer";
import { employerTodayTasks } from "@/server/services/today";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadDashboardSource, summariseJobs } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Today" };

const PERIODS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
];

export default async function DashboardPage({ searchParams }: PageProps<"/employer/dashboard">) {
  const ctx = await requireEmployer();
  const sp = await searchParams;
  const days = Number(PERIODS.find((p) => p.value === sp.days)?.value ?? 90);
  const jobId = typeof sp.job === "string" ? sp.job : undefined;
  const live = dataMode() !== "demo" ? await loadDashboardSource(ctx) : null;
  const d = dashboardData(ctx, { jobId, days }, live?.source);
  const t = d.totals;
  const openJobs = (
    await summariseJobs(
      ctx,
      d.scoped.filter((j) => j.status === "open"),
    )
  ).sort((a, b) => b.applications - a.applications);
  const titles = new Map(d.jobs.map((j) => [j.id, j.title]));
  const jobTitle = (id: string) => titles.get(id) ?? "Job";
  const candidateName = (id: string) => (live ? (live.candidateNames.get(id) ?? "Candidate") : demoCandidateName(id));
  const userName = (id: string) => (live ? (id === "system" || id === "autopilot" ? "Autopilot" : (live.userNames.get(id) ?? "Team member")) : demoUserName(id));
  // Shift and roster tasks come from the Teams workforce store, which the live site does not read here yet.
  const todayTasks = live ? [] : employerTodayTasks(db(), ctx.org.id);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const vStatus = verificationStatus(ctx.org);
  const vLabel = VERIFICATION_LABELS[vStatus];
  const publishReady = canPublishPublicly(ctx.org);

  const topTask = todayTasks[0];
  const heroNeedsYou = todayTasks.length > 0;
  const pulse = [
    { label: "Open jobs", hint: `${t.activeJobs} live`, done: t.activeJobs > 0 },
    { label: "Review", hint: t.readyForReview ? `${t.readyForReview} ready` : "Clear", done: t.readyForReview === 0 },
    { label: "Clarify", hint: t.pendingClarifications ? `${t.pendingClarifications} pending` : "Clear", done: t.pendingClarifications === 0 },
    { label: "Interview", hint: t.upcomingInterviews ? `${t.upcomingInterviews} up` : "None", done: t.upcomingInterviews > 0 },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title={`${greeting}, ${ctx.user.name.split(" ")[0]}`}
        description={`Move hiring forward at ${ctx.org.name} — what needs you, what's open, and who's ready next.`}
        actions={
          <>
            <UrlSelect param="job" label="Filter by job" value={jobId ?? ""} options={[{ value: "", label: "All jobs" }, ...d.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="w-56" />
            <UrlSelect param="days" label="Time period" value={String(days)} options={PERIODS} className="w-40" />
            {ctx.can("jobs:create") ? (
              <Button asChild>
                <Link href="/employer/jobs/new">
                  <Plus /> New job
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {!publishReady ? (
        <Card className="mb-6 border-amber-300/80 bg-amber-50/80 dark:border-amber-900/50 dark:bg-amber-950/20" data-testid="verification-pending-banner">
          <CardContent className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold">{vLabel.label}</p>
              <p className="text-sm text-muted-foreground">{vLabel.description}</p>
            </div>
            <Button asChild variant="secondary">
              <Link href={FULLY_VERIFY_HREF}>Verify your business</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {sp.welcome ? (
        <Card className="mb-6 border-primary/40">
          <CardContent className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold">Welcome to your workspace</p>
              <p className="text-sm text-muted-foreground">Create your first vacancy, define essential and preferred requirements, then share the application link.</p>
            </div>
            <Button asChild>
              <Link href="/employer/jobs/new">Create your first job</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <SidebarHero>
        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {heroNeedsYou ? <Inbox className="size-5 text-sidebar-muted" aria-hidden /> : <BriefcaseBusiness className="size-5 text-sidebar-muted" aria-hidden />}
              <span className="text-sm font-medium text-sidebar-muted">{heroNeedsYou ? "Needs you now" : "Hiring pulse"}</span>
            </div>
            <p className="mt-3 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{heroNeedsYou ? todayTasks.length : t.activeJobs}</p>
            <p className="mt-2 text-sm text-sidebar-muted">
              {heroNeedsYou && topTask
                ? topTask.title
                : t.activeJobs
                  ? `${t.activeJobs} open role${t.activeJobs === 1 ? "" : "s"} · ${formatNumber(t.applications)} applications in view`
                  : "No open jobs yet — create a vacancy to start matching"}
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
                <Link href={heroNeedsYou && topTask ? topTask.href : "/employer/jobs"}>
                  {heroNeedsYou && topTask ? topTask.actionLabel : t.activeJobs ? "View jobs" : "Create a job"}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="ghost" className="text-sidebar-foreground hover:bg-white/10 hover:text-sidebar-foreground">
                <Link href="/employer/candidates">Review candidates</Link>
              </Button>
            </div>
          </div>
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {pulse.map((step, i) => (
              <PulseStep key={step.label} index={i + 1} label={step.label} hint={step.hint} done={step.done} />
            ))}
          </ol>
        </div>
      </SidebarHero>

      <SurfaceSection className="mb-6" title="Today — what needs you" description="Shifts at risk, starters to help, time to approve and what blocks the next pay run. One row, one next action.">
        {todayTasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing needs attention right now. New gaps, proposals, timesheets and pay blockers will appear here as they happen.</p>
        ) : (
          <ul className="divide-y divide-border">
            {todayTasks.slice(0, 8).map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge tone={task.severity === "high" ? "danger" : "neutral"}>{task.kind.replaceAll("_", " ")}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{task.title}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{task.detail}</span>
                </span>
                <Button asChild size="sm" variant="secondary">
                  <Link href={task.href}>{task.actionLabel}</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SurfaceSection>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Active jobs" value={t.activeJobs} icon={BriefcaseBusiness} href="/employer/jobs" />
        <Kpi label="Applications" value={formatNumber(t.applications)} hint={`${PERIODS.find((p) => Number(p.value) === days)?.label}`} icon={Inbox} />
        <Kpi
          label="Meet essentials"
          value={formatNumber(t.meets)}
          hint={`${pct(t.meets, t.applications)}% of applications`}
          icon={CircleCheck}
          tone="positive"
          href="/employer/candidates?essential=meets"
        />
        <Kpi
          label="Missing information"
          value={formatNumber(t.insufficient)}
          hint={`${t.pendingClarifications} clarifications pending`}
          icon={CircleDashed}
          tone="warning"
          href="/employer/candidates?essential=insufficient_info"
        />
        <Kpi
          label="Ready for review"
          value={formatNumber(t.readyForReview)}
          hint={`${t.shortlisted} shortlisted`}
          icon={MessageSquareText}
          tone="intelligence"
          href="/employer/candidates?stage=ready_for_review"
        />
        <Kpi
          label="Upcoming interviews"
          value={t.upcomingInterviews}
          hint={t.avgHoursToReview !== null ? `Avg ${t.avgHoursToReview < 48 ? `${Math.round(t.avgHoursToReview)}h` : `${Math.round(t.avgHoursToReview / 24)}d`} to first review` : undefined}
          icon={CalendarDays}
          href="/employer/interviews"
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Recruitment funnel</CardTitle>
              <CardDescription>Applications that reached each stage in the selected period.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {t.applications ? (
              <FunnelBars data={d.funnel.map((f) => ({ label: STAGE_LABELS[f.stage], count: f.count }))} />
            ) : (
              <EmptyState title="No applications in this period" description="Share your application link or import applicants to get started." />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Essential requirements</CardTitle>
            <CardDescription>Stage 1 of matching. Missing information is never counted as a failure.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <StackedOutcomeBar counts={{ meets: t.meets, insufficient: t.insufficient, needsReview: t.needsReview, doesNotMeet: t.doesNotMeet }} />
            <div className="rounded-lg bg-surface-subtle p-3 text-[13px]">
              <p className="font-medium">Clarification response rate</p>
              <p className="text-muted-foreground">
                {t.clarificationResponseRate === null
                  ? "No clarifications sent in this period."
                  : `${Math.round(t.clarificationResponseRate * 100)}% of clarification requests sent in this period have been answered.`}
              </p>
            </div>
            <div>
              <p className="mb-2 text-[13px] font-medium">Top sources</p>
              <ul className="space-y-1.5">
                {d.sources.slice(0, 5).map((s) => (
                  <li key={s.source} className="flex items-center gap-3 text-[13px]">
                    <span className="w-28 truncate text-muted-foreground">{SOURCE_CHANNEL_LABELS[s.source as ApplicationSource]}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-bg">
                      <span className="block h-full rounded-full bg-chart-2" style={{ width: `${pct(s.count, t.applications)}%` }} />
                    </span>
                    <span className="w-12 text-right tabular-nums">{formatNumber(s.count)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Active vacancies</CardTitle>
            <CardDescription>All-time applications per open job, with live matching outcomes.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/employer/jobs">
              All jobs <ArrowRight />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-border bg-surface-subtle text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-5 py-2 font-medium">
                    Job
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Applications
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    New (7d)
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Meet essentials
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Missing info
                  </th>
                  <th scope="col" className="px-5 py-2 text-right font-medium">
                    Shortlisted
                  </th>
                </tr>
              </thead>
              <tbody>
                {openJobs.map((s) => (
                  <tr key={s.job.id} className="border-b border-border last:border-0 hover:bg-surface-subtle">
                    <td className="px-5 py-2.5">
                      <Link href={`/employer/jobs/${s.job.id}`} className="font-medium hover:text-primary hover:underline">
                        {s.job.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">{s.job.location.label}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(s.applications)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{s.newLast7d ? <Badge tone="primary">+{s.newLast7d}</Badge> : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(s.counts.meets)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(s.counts.insufficient_info)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.shortlisted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Clarification queue</CardTitle>
            <CardDescription>Waiting on candidates, soonest due first.</CardDescription>
          </CardHeader>
          <CardContent>
            {d.pendingClar.length === 0 ? (
              <p className="text-sm text-muted-foreground">No pending clarifications.</p>
            ) : (
              <ul className="space-y-3">
                {d.pendingClar.map((c) => (
                  <li key={c.id} className="text-sm">
                    <Link href={`/employer/candidates/${c.applicationId}`} className="font-medium hover:text-primary hover:underline">
                      {candidateName(c.candidateId)}
                    </Link>
                    <p className="line-clamp-1 text-[13px] text-muted-foreground">“{c.question}”</p>
                    <p className="text-xs text-muted-foreground">
                      {jobTitle(c.jobId)} · due {relativeTime(c.dueAt)} · {c.createdBy === "autopilot" ? "Autopilot" : userName(c.createdBy)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Upcoming interviews</CardTitle>
            <CardDescription>Calendar sync isn’t connected; times are tracked here.</CardDescription>
          </CardHeader>
          <CardContent>
            {d.interviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing scheduled.</p>
            ) : (
              <ul className="space-y-3">
                {d.interviews.map((i) => (
                  <li key={i.id} className="flex items-start gap-3 text-sm">
                    <Timer className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
                    <div>
                      <p className="font-medium">{candidateName(i.candidateId)}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {formatDateTime(i.scheduledAt, i.timezone)} · {jobTitle(i.jobId)}
                      </p>
                      <Badge tone={i.status === "confirmed" ? "positive" : i.status === "reschedule_requested" ? "warning" : "neutral"} className="mt-1">
                        {i.status.replace("_", " ")}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>From the organisation audit log.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {d.recentActivity.map((l) => (
                <li key={l.id} className="text-[13px]">
                  <p>
                    <span className="font-medium">{userName(l.actorId)}</span> <span className="text-muted-foreground">{l.action.replaceAll(".", " ").replaceAll("_", " ")}</span>
                  </p>
                  {l.detail ? <p className="line-clamp-1 text-muted-foreground">{l.detail}</p> : null}
                  <p className="text-xs text-muted-foreground">{relativeTime(l.at)}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
