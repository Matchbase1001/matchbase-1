import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, Inbox } from "lucide-react";
import { AstryxDashboard } from "@/components/astryx/dashboard";
import { Button } from "@/components/ui/button";
import { PulseStep, SidebarHero } from "@/components/shell/app-page";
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
import { perfLog, perfStart } from "@/server/perf-log";

export const metadata: Metadata = { title: "Today" };

const PERIODS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
];

export default async function DashboardPage({ searchParams }: PageProps<"/employer/dashboard">) {
  const started = perfStart();
  try {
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

  const hero = (
    <SidebarHero className="mb-0">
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
  );

  return (
    <AstryxDashboard
      hero={hero}
      title={`${greeting}, ${ctx.user.name.split(" ")[0]}`}
      description={`Move hiring forward at ${ctx.org.name} — what needs you, what's open, and who's ready next.`}
      jobFilter={{ value: jobId ?? "", options: [{ value: "", label: "All jobs" }, ...d.jobs.map((j) => ({ value: j.id, label: j.title }))] }}
      periodFilter={{ value: String(days), options: PERIODS }}
      canCreateJob={ctx.can("jobs:create")}
      verification={publishReady ? null : { label: vLabel.label, description: vLabel.description, href: FULLY_VERIFY_HREF }}
      isWelcome={!!sp.welcome}
      tasks={todayTasks.slice(0, 8).map((task) => ({
        id: task.id,
        isUrgent: task.severity === "high",
        kind: task.kind.replaceAll("_", " "),
        title: task.title,
        detail: task.detail,
        href: task.href,
        actionLabel: task.actionLabel,
      }))}
      kpis={[
        { label: "Active jobs", value: formatNumber(t.activeJobs), icon: "jobs", tone: "neutral", href: "/employer/jobs" },
        { label: "Applications", value: formatNumber(t.applications), hint: PERIODS.find((p) => Number(p.value) === days)?.label, icon: "applications", tone: "neutral" },
        {
          label: "Meet essentials",
          value: formatNumber(t.meets),
          hint: `${pct(t.meets, t.applications)}% of applications`,
          icon: "meets",
          tone: "success",
          href: "/employer/candidates?essential=meets",
        },
        {
          label: "Missing information",
          value: formatNumber(t.insufficient),
          hint: `${t.pendingClarifications} clarifications pending`,
          icon: "missing",
          tone: "warning",
          href: "/employer/candidates?essential=insufficient_info",
        },
        { label: "Ready for review", value: formatNumber(t.readyForReview), hint: `${t.shortlisted} shortlisted`, icon: "review", tone: "accent", href: "/employer/candidates?stage=ready_for_review" },
        {
          label: "Upcoming interviews",
          value: formatNumber(t.upcomingInterviews),
          hint: t.avgHoursToReview !== null ? `Avg ${t.avgHoursToReview < 48 ? `${Math.round(t.avgHoursToReview)}h` : `${Math.round(t.avgHoursToReview / 24)}d`} to first review` : undefined,
          icon: "interviews",
          tone: "neutral",
          href: "/employer/interviews",
        },
      ]}
      funnel={t.applications ? d.funnel.map((f) => ({ label: STAGE_LABELS[f.stage], count: f.count })) : []}
      outcomes={{ meets: t.meets, insufficient: t.insufficient, needsReview: t.needsReview, doesNotMeet: t.doesNotMeet }}
      clarificationRate={
        t.clarificationResponseRate === null
          ? "No clarifications sent in this period."
          : `${Math.round(t.clarificationResponseRate * 100)}% of clarification requests sent in this period have been answered.`
      }
      sources={d.sources.slice(0, 5).map((s) => ({ label: SOURCE_CHANNEL_LABELS[s.source as ApplicationSource], count: formatNumber(s.count), percent: pct(s.count, t.applications) }))}
      vacancies={openJobs.map((s) => ({
        id: s.job.id,
        title: s.job.title,
        location: s.job.location.label,
        applications: s.applications,
        newLast7d: s.newLast7d,
        meets: s.counts.meets,
        missing: s.counts.insufficient_info,
        shortlisted: s.shortlisted,
      }))}
      clarifications={d.pendingClar.map((c) => ({
        id: c.id,
        href: `/employer/candidates/${c.applicationId}`,
        name: candidateName(c.candidateId),
        question: c.question,
        meta: `${jobTitle(c.jobId)} · due ${relativeTime(c.dueAt)} · ${c.createdBy === "autopilot" ? "Autopilot" : userName(c.createdBy)}`,
      }))}
      interviews={d.interviews.map((i) => ({
        id: i.id,
        name: candidateName(i.candidateId),
        when: formatDateTime(i.scheduledAt, i.timezone),
        jobTitle: jobTitle(i.jobId),
        status: i.status.replace("_", " "),
        statusVariant: i.status === "confirmed" ? "success" : i.status === "reschedule_requested" ? "warning" : "neutral",
      }))}
      activity={d.recentActivity.map((l) => ({
        id: l.id,
        actor: userName(l.actorId),
        action: l.action.replaceAll(".", " ").replaceAll("_", " "),
        detail: l.detail || undefined,
        when: relativeTime(l.at),
      }))}
    />
  );
  } finally {
    perfLog("page.employer.dashboard", started);
  }
}
