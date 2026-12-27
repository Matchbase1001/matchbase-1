import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Briefcase, Calendar, Check, ChevronRight, Clock, Mail, MapPin, Send, UserRound } from "lucide-react";
import { ExceptionStrip } from "@/components/shell/app-page";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import { formatSalaryRange } from "@/lib/matching/units";
import { TEAMS_LOCKED_MESSAGE, TEAMS_MY_WORK_HOME } from "@/lib/products/routing";
import { cn } from "@/lib/utils";
import { getSessionUser } from "@/server/auth/session";
import { loadSupabaseCandidate } from "@/server/auth/supabase-context";
import { loadCandidateApplicationRows, loadCandidateJobSearch } from "@/server/queries/hiring-data";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { candidateApplications, homeRecommendations, jobFit, type HomeRecommendationResult } from "@/server/queries/candidate";
import { listEmploymentsForUser } from "@/server/queries/workplace";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "Home" };

/**
 * Hiring home: job search only. Workplace schedule, pay and requests live in
 * Matchbase Teams. Profile and availability live under Me.
 */
export default async function CandidateToday({ searchParams }: { searchParams: Promise<{ teams?: string }> }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const teamsLocked = (await searchParams).teams === "locked";
  const liveAccount = dataMode() === "supabase";

  let candidate: {
    id: string;
    fullName: string;
    preferredName: string;
    experience: unknown[];
    skills: unknown[];
    qualifications: unknown[];
    photo?: unknown;
  };
  let apps: ReturnType<typeof candidateApplications> = [];
  let pending: { question: string }[] = [];
  let invitations: { orgId: string; jobTitle?: string; orgName?: string }[] = [];
  let recommendations: HomeRecommendationResult = { jobs: [], appliedMatches: 0 };
  let upcomingShiftCount = 0;
  let workplaces: { id: string }[] = [];

  if (!liveAccount) {
    const state = wf(db());
    const demoCandidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
    if (!demoCandidate) {
      if (teamsLocked) {
        return (
          <div className="space-y-6">
            <header>
              <p className="text-sm font-medium text-primary">Job search</p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight text-navy">Home</h1>
              <p className="mt-1 text-sm text-muted-foreground">Your job search stays available while you wait to join a team.</p>
            </header>
            <ExceptionStrip>
              <span role="status">{TEAMS_LOCKED_MESSAGE}</span>
            </ExceptionStrip>
          </div>
        );
      }
      redirect("/candidate/employee");
    }
    candidate = demoCandidate;
    apps = candidateApplications(demoCandidate);
    pending = state.clarifications.filter((c) => c.candidateId === demoCandidate.id && c.status === "pending");
    invitations = state.candidateInvitations
      .filter((i) => i.candidateId === demoCandidate.id && i.status === "pending")
      .map((invite) => ({
        orgId: invite.orgId,
        jobTitle: state.jobs.find((item) => item.id === invite.jobId)?.title,
        orgName: state.organisations.find((item) => item.id === invite.orgId)?.name,
      }));
    recommendations = homeRecommendations(demoCandidate, 3);
    const employments = await listEmploymentsForUser(user.id, { candidateId: demoCandidate.id });
    const employeeIds = new Set(employments.map((item) => item.id));
    upcomingShiftCount = (state.shiftAssignments ?? []).filter(
      (shift) => employeeIds.has(shift.employeeId) && (shift.status === "accepted" || shift.status === "confirmed") && Date.parse(shift.startsAt) > Date.now(),
    ).length;
    workplaces = employments.filter((item) => item.status === "active" || item.status === "onboarding");
  } else {
    const loaded = await loadSupabaseCandidate(user.id, user.candidateId);
    candidate = {
      id: loaded?.id ?? user.id,
      fullName: loaded?.fullName || user.name || "there",
      preferredName: loaded?.preferredName ?? "",
      experience: Array.isArray(loaded?.experience) ? loaded.experience : [],
      skills: Array.isArray(loaded?.skills) ? loaded.skills : [],
      qualifications: Array.isArray(loaded?.qualifications) ? loaded.qualifications : [],
      photo: loaded?.photo,
    };
    const employments = await listEmploymentsForUser(user.id, { candidateId: candidate.id || undefined });
    workplaces = employments.filter((item) => item.status === "active" || item.status === "onboarding");
    if (loaded) {
      apps = await loadCandidateApplicationRows(loaded);
      pending = apps.flatMap((a) => Array.from({ length: a.pendingQuestions }, () => ({ question: `${a.jobTitle} · ${a.orgName}` })));
      const search = await loadCandidateJobSearch(loaded);
      const fits = search.jobs
        .filter((p) => !search.appliedJobIds.has(p.job.id))
        .map((p) => ({ ...p, fit: jobFit(loaded, p.job) }))
        .filter((r) => r.fit.employerSide.essential !== "does_not_meet" && !r.fit.candidateSide.dimensions.some((d) => d.status === "misaligned" && (d.key === "location" || d.key === "arrangement")));
      recommendations = {
        appliedMatches: 0,
        jobs: fits.slice(0, 3).map((r) => ({ job: r.job, orgName: r.orgName, percent: null, reason: "Fits the requirements saved on your profile." })),
      };
    }
  }

  const active = apps.filter((a) => a.stage !== "closed" && a.stage !== "hired");
  const interviewCount = apps.filter((a) => a.nextInterview).length;

  const firstName = candidate.preferredName || candidate.fullName.split(" ")[0] || "there";
  const hour = Number(new Intl.DateTimeFormat("en-AU", { hour: "numeric", hourCycle: "h23", timeZone: "Australia/Sydney" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const profileItems = [
    { label: "Employment history", done: candidate.experience.length > 0, optional: false, href: "/candidate/profile" },
    { label: "Skills and experience", done: candidate.skills.length > 0 && candidate.experience.length > 0, optional: false, href: "/candidate/profile" },
    { label: "Qualifications", done: candidate.qualifications.length > 0, optional: false, href: "/candidate/profile" },
    { label: "Profile photo", done: Boolean(candidate.photo), optional: true, href: "/candidate/profile" },
  ];
  const required = profileItems.filter((item) => !item.optional);
  const profilePercent = Math.round((required.filter((item) => item.done).length / required.length) * 100);

  const attention: { id: string; title: string; body: string; href: string; action: string; icon: "mail" | "user" }[] = [];
  if (invitations.length) {
    const invite = invitations[0]!;
    attention.push({
      id: "invite",
      title: invitations.length === 1 ? "New employer invitation" : `${invitations.length} employer invitations`,
      body: invite.jobTitle ? `${invite.orgName ?? "An employer"} invited you to apply for ${invite.jobTitle}.` : "You've been invited to apply for a position.",
      href: "/candidate/invitations",
      action: "Review invitation",
      icon: "mail",
    });
  }
  if (pending.length) {
    attention.push({
      id: "clarify",
      title: pending.length === 1 ? "Answer an employer question" : `${pending.length} employer questions`,
      body: pending[0]!.question,
      href: "/candidate/messages?view=hiring",
      action: "Answer now",
      icon: "mail",
    });
  }
  if (profilePercent < 100) {
    attention.push({
      id: "profile",
      title: "Complete your professional profile",
      body: "Add Employment history, skills and qualifications to your profile",
      href: "/candidate/profile",
      action: "Complete profile",
      icon: "user",
    });
  }

  return (
    <div className="@container space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-primary">Job search</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-navy">
            {greeting}, {firstName} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Your next opportunity starts here. Here&apos;s what&apos;s happening with your career.</p>
        </div>
        <Button asChild variant="secondary">
          <Link href="/candidate/profile">
            <UserRound aria-hidden />
            View your profile
          </Link>
        </Button>
      </header>

      {teamsLocked ? (
        <ExceptionStrip>
          <span role="status">{TEAMS_LOCKED_MESSAGE}</span>
        </ExceptionStrip>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard
          href="/candidate/applications"
          icon={Send}
          label="Active applications"
          value={active.length}
          sub={pending.length ? `${pending.length} awaiting your answer` : active.length ? "Still with employers" : "None in play"}
          subTone={pending.length || active.length ? "positive" : "muted"}
        />
        <SummaryCard href="/candidate/applications" icon={Calendar} label="Upcoming interviews" value={interviewCount} sub="On your calendar" subTone="muted" />
        <SummaryCard
          href="/candidate/invitations"
          icon={Mail}
          label="New invitations"
          value={invitations.length}
          sub={invitations.length ? "Action required" : "None waiting"}
          subTone={invitations.length ? "warning" : "muted"}
        />
      </div>

      <div className="grid items-start gap-4 @5xl:grid-cols-[1.35fr_0.9fr]">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-navy">Your attention</h2>
              <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                {attention.length} {attention.length === 1 ? "action" : "actions"}
              </span>
            </div>
            {attention.length ? (
              <ul className="mt-4 divide-y divide-border">
                {attention.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                      {item.icon === "user" ? <UserRound className="size-4" /> : <Mail className="size-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-navy">{item.title}</span>
                      <span className="block truncate text-sm text-muted-foreground">{item.body}</span>
                    </span>
                    <Link href={item.href} className="shrink-0 text-sm font-medium text-primary hover:underline">
                      {item.action} <span aria-hidden>→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Nothing needs you right now.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-navy">Your professional profile</h2>
              <Link href="/candidate/profile" className="text-sm font-medium text-positive-fg hover:underline">
                {profilePercent === 100 ? "Complete" : "Growing"} <span aria-hidden>→</span>
              </Link>
            </div>
            <div className="mt-4 flex items-end gap-4">
              <p className="text-4xl font-semibold tracking-tight text-navy">{profilePercent}%</p>
              <div className="mb-1 min-w-0 flex-1">
                <div className="h-2 overflow-hidden rounded-full bg-neutral-bg" role="meter" aria-valuenow={profilePercent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completion">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${profilePercent}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">Profile completion · {profilePercent === 100 ? "The required sections are filled in." : "You're making progress."}</p>
              </div>
            </div>
            <ul className="mt-4 space-y-2.5">
              {profileItems.map((item) => (
                <li key={item.label}>
                  <Link href={item.href} className="flex items-center gap-2 text-sm hover:underline">
                    {item.done ? <Check className="size-4 text-positive-fg" /> : <span className="size-4 rounded-full border border-border" />}
                    <span className="flex-1 text-foreground">{item.label}</span>
                    <span className={cn("text-xs font-medium", item.done ? "text-positive-fg" : item.optional ? "text-muted-foreground" : "text-warning-fg")}>
                      {item.done ? "Complete" : item.optional ? "Optional" : "Incomplete"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid items-start gap-4 @5xl:grid-cols-[1.35fr_0.9fr]">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-navy">Recommended for you</h2>
              <Link href="/candidate/jobs" className="text-sm font-medium text-primary hover:underline">
                View all jobs <span aria-hidden>→</span>
              </Link>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Open roles that overlap your skills or experience, and fit your location.</p>
            {recommendations.jobs.length ? (
              <ul className="mt-4 space-y-3">
                {recommendations.jobs.map((row) => (
                  <li key={row.job.id}>
                    <Link href={`/candidate/jobs/${row.job.id}`} className="block rounded-xl border border-border p-4 transition-colors hover:border-primary/40 hover:bg-primary-soft/40">
                      <span className="flex items-start gap-3">
                        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-neutral-bg text-xs font-semibold tracking-wide text-navy">{initials(row.orgName)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-3">
                            <span>
                              <span className="block font-semibold text-navy">{row.job.title}</span>
                              <span className="block text-sm text-muted-foreground">
                                {row.orgName} · {row.job.location.city}
                              </span>
                            </span>
                            {row.percent !== null ? (
                              <span
                                className="shrink-0 rounded-full bg-positive-bg px-2 py-0.5 text-xs font-semibold text-positive-fg"
                                title="Compared across skills, experience, qualifications, location, pay, and preferences."
                              >
                                {row.percent}% match
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span>{row.job.employmentTypes.map((type) => EMPLOYMENT_TYPE_LABELS[type]).join(", ")}</span>
                            {row.job.salary ? <span>{formatSalaryRange(row.job.salary)}</span> : null}
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3" aria-hidden />
                              {ARRANGEMENT_LABELS[row.job.arrangement]}
                            </span>
                          </span>
                          <span className="mt-2 block text-sm text-muted-foreground">{row.reason}</span>
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                {recommendations.appliedMatches > 0
                  ? "The open roles that match your skills, experience, and location are already in your applications."
                  : "No open roles match your skills, experience, and location right now."}{" "}
                <Link href={recommendations.appliedMatches > 0 ? "/candidate/applications" : "/candidate/jobs"} className="font-medium text-primary hover:underline">
                  {recommendations.appliedMatches > 0 ? "View applications" : "Browse every open job"}
                </Link>
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <h2 className="text-base font-semibold text-navy">Your employment activity</h2>
            <p className="mt-1 text-sm text-muted-foreground">Stay connected with your current workplaces.</p>
            <ul className="mt-4 space-y-2">
              <ActivityRow
                href={workplaces.length ? TEAMS_MY_WORK_HOME : "/candidate/employee"}
                icon={Briefcase}
                title="My workplaces"
                body="Manage your employment connections."
                meta={workplaces.length ? `${workplaces.length} active` : "None yet"}
                metaTone={workplaces.length ? "positive" : "muted"}
              />
              <ActivityRow href="/candidate/availability" icon={Calendar} title="Availability" body="Keep your working preferences up to date." />
              <ActivityRow
                href={workplaces.length ? TEAMS_MY_WORK_HOME : "/candidate/employee"}
                icon={Clock}
                title="Upcoming shifts"
                body={upcomingShiftCount ? `${upcomingShiftCount} on your roster.` : "See your scheduled working hours."}
              />
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}

function SummaryCard({ href, icon: Icon, label, value, sub, subTone }: { href: string; icon: typeof Send; label: string; value: number; sub: string; subTone: "positive" | "warning" | "muted" }) {
  return (
    <Link href={href} className="flex items-start justify-between gap-3 rounded-3xl border border-card-border bg-surface shadow-card p-4 transition-colors hover:border-primary/40">
      <span>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
            <Icon className="size-4" />
          </span>
          {label}
        </span>
        <span className="mt-3 block text-3xl font-semibold tracking-tight text-navy">{value}</span>
        <span className={cn("mt-1 block text-sm", subTone === "positive" && "text-positive-fg", subTone === "warning" && "text-warning-fg", subTone === "muted" && "text-muted-foreground")}>
          {sub}
        </span>
      </span>
      <ChevronRight className="mt-1 size-4 text-muted-foreground" aria-hidden />
    </Link>
  );
}

function ActivityRow({
  href,
  icon: Icon,
  title,
  body,
  meta,
  metaTone = "muted",
}: {
  href: string;
  icon: typeof Briefcase;
  title: string;
  body: string;
  meta?: string;
  metaTone?: "positive" | "muted";
}) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 rounded-xl px-1 py-2 hover:bg-primary-soft/50">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-navy">{title}</span>
          <span className="block text-sm text-muted-foreground">{body}</span>
        </span>
        {meta ? <span className={cn("text-xs font-medium", metaTone === "positive" ? "text-positive-fg" : "text-muted-foreground")}>{meta}</span> : null}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
