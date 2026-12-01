import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Inbox, MessageCircleQuestion } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ExceptionStrip, MetricTile, MetricTileGrid, SidebarHero } from "@/components/shell/app-page";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { candidateApplications } from "@/server/queries/candidate";
import { TEAMS_LOCKED_MESSAGE } from "@/lib/products/routing";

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
  const state = wf(db());
  const candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
  if (!candidate) {
    if (teamsLocked) {
      return (
        <div className="space-y-6">
          <PageHeader eyebrow="Matchbase Hiring" title="Home" description="Your job search stays available while you wait to join a team." />
          <ExceptionStrip>
            <span role="status">{TEAMS_LOCKED_MESSAGE}</span>
          </ExceptionStrip>
        </div>
      );
    }
    redirect("/candidate/employee"); // employee-only users land on My Job
  }

  const apps = candidateApplications(candidate);
  const active = apps.filter((a) => a.stage !== "closed" && a.stage !== "hired");
  const pending = state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending");
  const invitations = state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending");
  const nextInterview = apps.find((a) => a.nextInterview);
  const orgName = (id: string) => state.organisations.find((o) => o.id === id)?.name ?? "An employer";

  const firstName = candidate.preferredName || candidate.fullName.split(" ")[0];
  const interviewCount = apps.filter((a) => a.nextInterview).length;
  const heroFocus = pending.length ? "clarifications" : nextInterview?.nextInterview ? "interview" : "search";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Job search"
        title={`Home, ${firstName}`}
        description="What needs you next — clarifications, interviews, and invitations."
      />
      {teamsLocked ? (
        <ExceptionStrip>
          <span role="status">{TEAMS_LOCKED_MESSAGE}</span>
        </ExceptionStrip>
      ) : null}

      {pending.length > 0 || nextInterview?.nextInterview ? (
        <SidebarHero>
          <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.2fr_auto] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {heroFocus === "clarifications" ? (
                  <MessageCircleQuestion className="size-5 text-sidebar-muted" aria-hidden />
                ) : (
                  <Inbox className="size-5 text-sidebar-muted" aria-hidden />
                )}
                <span className="text-sm font-medium text-sidebar-muted">
                  {heroFocus === "clarifications" ? "Needs you now" : "Next interview"}
                </span>
              </div>
              <p className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                {heroFocus === "clarifications"
                  ? pending.length === 1
                    ? `${orgName(pending[0]!.orgId)} has a question`
                    : `${pending.length} questions waiting`
                  : nextInterview?.nextInterview
                    ? nextInterview.jobTitle
                    : "You're clear"}
              </p>
              <p className="mt-2 text-sm text-sidebar-muted">
                {heroFocus === "clarifications"
                  ? pending[0]!.question
                  : nextInterview?.nextInterview
                    ? `${nextInterview.orgName} · ${new Date(nextInterview.nextInterview.at).toLocaleString("en-AU")}`
                    : null}
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
                  <Link href={heroFocus === "clarifications" ? "/candidate/messages?view=hiring" : "/candidate/applications"}>
                    {heroFocus === "clarifications" ? "Answer now" : "View application"}
                    <ArrowRight />
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </SidebarHero>
      ) : null}

      <MetricTileGrid className="sm:grid-cols-3 xl:grid-cols-3">
        <MetricTile href="/candidate/applications" label="Active applications" value={active.length} sub="Still in play" />
        <MetricTile href="/candidate/applications" label="Upcoming interviews" value={interviewCount} sub="On your calendar" alert={interviewCount > 0} />
        <MetricTile href="/candidate/invitations" label="New invitations" value={invitations.length} sub="Waiting on you" alert={invitations.length > 0} />
      </MetricTileGrid>

      {nextInterview?.nextInterview && heroFocus !== "interview" ? (
        <Card><CardContent className="p-5">
          <p className="font-semibold">Next interview</p>
          <p className="text-sm text-muted-foreground">{nextInterview.jobTitle} · {nextInterview.orgName} · {new Date(nextInterview.nextInterview.at).toLocaleString("en-AU")}</p>
          <p className="mt-2 text-sm"><Link href="/candidate/applications" className="font-medium text-primary hover:underline">View application</Link></p>
        </CardContent></Card>
      ) : null}
    </div>
  );
}
