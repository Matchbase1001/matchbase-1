import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarClock, Eye, EyeOff, Inbox, MessageCircleQuestion, Send, Sparkles } from "lucide-react";
import { fitHeadline } from "@/components/candidate/two-way-fit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DemoNotice, EmptyState } from "@/components/ui/misc";
import { freshness } from "@/lib/domain/freshness";
import { CANDIDATE_STAGE } from "@/lib/domain/labels";
import { summariseAvailability } from "@/lib/domain/time";
import { formatSalaryRange } from "@/lib/matching/units";
import { formatDateTime, relativeTime } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { candidateApplications, recommendedJobs } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "Home" };

export default async function CandidateDashboard() {
  const { candidate, user } = await requireCandidate();
  const state = db();
  const apps = candidateApplications(candidate);
  const active = apps.filter((a) => a.stage !== "closed" && a.stage !== "hired");
  const pending = state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending");
  const invitations = state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending");
  const interviews = apps.filter((a) => a.nextInterview);
  const av = freshness(candidate.availabilityUpdatedAt, "availability");
  const pay = freshness(candidate.salaryUpdatedAt, "salary");
  const recs = candidate.notificationPrefs.jobRecommendations ? recommendedJobs(candidate) : [];
  const orgName = (id: string) => state.organisations.find((o) => o.id === id)?.name ?? "An employer";
  const jobTitle = (id: string) => state.jobs.find((j) => j.id === id)?.title ?? "a role";
  const visible = candidate.marketplace.discoverable && !candidate.marketplace.paused;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Hi {candidate.preferredName}</h1>
          <p className="text-sm text-muted-foreground">{active.length ? `You have ${active.length} active application${active.length === 1 ? "" : "s"}.` : "Find a role that fits your life."}</p>
        </div>
        {user.isDemo ? <DemoNotice>Fictional candidate profile</DemoNotice> : null}
      </div>

      {pending.length ? (
        <Card className="border-warning-fg/30 bg-warning-bg/40">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning-fg">
              <MessageCircleQuestion className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{pending.length === 1 ? `${orgName(pending[0].orgId)} has a quick question` : `${pending.length} quick questions from employers`}</p>
              <p className="truncate text-sm text-muted-foreground">{pending[0].question}</p>
            </div>
            <Button asChild>
              <Link href="/candidate/messages">
                Answer now <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Send />} label="Active applications" value={active.length} href="/candidate/applications" />
        <Stat icon={<CalendarClock />} label="Upcoming interviews" value={interviews.length} href="/candidate/applications" />
        <Stat icon={<Inbox />} label="New invitations" value={invitations.length} href="/candidate/invitations" />
        <Stat icon={visible ? <Eye /> : <EyeOff />} label="Marketplace" value={visible ? "Visible" : candidate.marketplace.discoverable ? "Paused" : "Hidden"} href="/candidate/privacy" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Your applications</CardTitle>
                <CardDescription>Latest updates first</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href="/candidate/applications">View all</Link>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {apps.length ? (
                <ul className="divide-y divide-border">
                  {apps.slice(0, 5).map((a) => {
                    const s = CANDIDATE_STAGE[a.stage];
                    return (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <Link href={`/candidate/jobs/${a.jobId}`} className="font-medium hover:underline">
                            {a.jobTitle}
                          </Link>
                          <p className="text-[13px] text-muted-foreground">
                            {a.orgName} · updated {relativeTime(a.updatedAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {a.nextInterview ? <span className="text-xs text-muted-foreground">Interview {formatDateTime(a.nextInterview.at)}</span> : null}
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="p-5">
                  <EmptyState
                    title="No applications yet"
                    description="Browse jobs and apply with your saved profile in a couple of clicks."
                    action={
                      <Button asChild size="sm">
                        <Link href="/candidate/jobs">Browse jobs</Link>
                      </Button>
                    }
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {recs.length ? (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Sparkles className="size-4 text-intelligence" aria-hidden /> Jobs that fit you
                  </CardTitle>
                  <CardDescription>Matched both ways: their requirements and your preferences.</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/candidate/jobs">All jobs</Link>
                </Button>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                {recs.map(({ job, orgName: o, fit }) => {
                  const h = fitHeadline(fit);
                  return (
                    <Link key={job.id} href={`/candidate/jobs/${job.id}`} className="rounded-lg border border-border p-4 transition-colors hover:border-primary/50 hover:bg-surface-subtle">
                      <p className="font-medium">{job.title}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {o} · {job.location.label}
                      </p>
                      <p className="mt-1 text-[13px]">{formatSalaryRange(job.salary)}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge tone={h.tone}>{h.label}</Badge>
                        <Badge tone="intelligence">
                          {fit.candidateSide.alignedCount}/{fit.candidateSide.dimensions.length} preferences
                        </Badge>
                      </div>
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Keep your profile current</CardTitle>
              <CardDescription>Employers see when information was last updated.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Freshness label="Availability" detail={summariseAvailability(candidate.availability)} status={av.status} when={av.label} href="/candidate/availability" />
              <Freshness
                label="Pay expectation"
                detail={candidate.preferences.salary ? `${candidate.preferences.salary.currency} ${candidate.preferences.salary.amount} per ${candidate.preferences.salary.period}` : "Not set"}
                status={pay.status}
                when={pay.label}
                href="/candidate/preferences"
              />
            </CardContent>
          </Card>
          {invitations.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Invitations</CardTitle>
                <CardDescription>Employers who found you on the marketplace</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {invitations.slice(0, 3).map((i) => (
                  <Link key={i.id} href="/candidate/invitations" className="block rounded-lg border border-border p-3 text-sm hover:bg-surface-subtle">
                    <p className="font-medium">{jobTitle(i.jobId)}</p>
                    <p className="text-[13px] text-muted-foreground">{orgName(i.orgId)}</p>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: React.ReactNode; href: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong">
      <span className="flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary [&_svg]:size-4">{icon}</span>
      <span>
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className="block text-lg font-semibold tabular-nums">{value}</span>
      </span>
    </Link>
  );
}

function Freshness({ label, detail, status, when, href }: { label: string; detail: string; status: "fresh" | "ageing" | "stale"; when: string; href: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg bg-surface-subtle p-3">
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        <p className="truncate text-[13px] text-muted-foreground">{detail}</p>
        <p className={status === "stale" ? "text-xs text-warning-fg" : "text-xs text-muted-foreground"}>{when}</p>
      </div>
      <Button asChild variant="secondary" size="sm">
        <Link href={href}>{status === "fresh" ? "Edit" : "Confirm"}</Link>
      </Button>
    </div>
  );
}
