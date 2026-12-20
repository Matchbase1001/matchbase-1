import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CalendarOff, Download, MapPin, Phone, Video } from "lucide-react";
import { FeedbackDialog, InterviewStatusActions } from "@/components/interviews/interview-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { MetricTile, MetricTileGrid } from "@/components/shell/app-page";
import type { Interview, InterviewStatus } from "@/lib/domain/types";
import { formatDateTime, isPast, relativeTime } from "@/lib/utils";
import { canSeeJob, requireEmployer, visibleJobs } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { candidateName, userName as demoUserName } from "@/server/queries/employer";
import { listOrgMembers } from "@/server/queries/hiring-data";
import { loadHiringBoard } from "@/server/queries/live-board";

export const metadata: Metadata = { title: "Interviews" };

const STATUS: Record<InterviewStatus, { label: string; tone: "neutral" | "positive" | "warning" | "danger" | "primary" }> = {
  proposed: { label: "Awaiting confirmation", tone: "neutral" },
  confirmed: { label: "Interview scheduled", tone: "positive" },
  reschedule_requested: { label: "Reschedule requested", tone: "warning" },
  completed: { label: "Completed", tone: "primary" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

const REC: Record<string, string> = { strong_yes: "Strong yes", yes: "Yes", no: "No", strong_no: "Strong no" };
const FORMAT_ICON = { video: Video, phone: Phone, onsite: MapPin } as const;

/** Interviews more than two hours past their start are treated as awaiting an outcome. */
const isOpen = (i: Interview) => i.status !== "completed" && i.status !== "cancelled";

function bucketInterviews(all: Interview[], now = Date.now()) {
  const cutoff = now - 2 * 3_600_000;
  return {
    attention: all.filter((i) => i.status === "reschedule_requested"),
    upcoming: all.filter((i) => isOpen(i) && i.status !== "reschedule_requested" && Date.parse(i.scheduledAt) >= cutoff).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    awaitingOutcome: all.filter((i) => isOpen(i) && i.status !== "reschedule_requested" && Date.parse(i.scheduledAt) < cutoff),
    past: all
      .filter((i) => !isOpen(i))
      .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))
      .slice(0, 20),
  };
}

export default async function InterviewsPage() {
  const ctx = await requireEmployer("applications:view");
  const board = dataMode() === "supabase" ? await loadHiringBoard(ctx.org.id) : undefined;
  const members = dataMode() === "supabase" ? await listOrgMembers(ctx.org.id) : [];
  const memberNames = new Map(members.map((member) => [member.id, member.name]));
  const userName = (userId: string) => (userId === "system" || userId === "autopilot" ? "Autopilot" : (memberNames.get(userId) ?? (dataMode() === "demo" ? demoUserName(userId) : "Team member")));
  const jobs = new Map((board ? board.jobs : visibleJobs(ctx)).filter((job) => canSeeJob(ctx, job)).map((j) => [j.id, j]));
  const all = (board ? board.interviews : db().interviews).filter((i) => i.orgId === ctx.org.id && jobs.has(i.jobId));
  const nameOf = (id: string) => candidateName(id, board?.candidates);
  const { attention, upcoming, awaitingOutcome, past } = bucketInterviews(all);
  const canManage = ctx.can("interviews:manage");
  const canFeedback = ctx.can("feedback:write");

  const row = (i: Interview) => {
    const job = jobs.get(i.jobId)!;
    const s = STATUS[i.status];
    const Icon = FORMAT_ICON[i.format];
    const name = nameOf(i.candidateId);
    return (
      <li key={i.id} className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-start">
        <div className="w-44 shrink-0 text-sm">
          <p className="font-medium">{formatDateTime(i.scheduledAt, i.timezone)}</p>
          <p className="text-xs text-muted-foreground">
            {i.durationMinutes} min · {relativeTime(i.scheduledAt)}
          </p>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm">
            <Link href={`/employer/candidates/${i.applicationId}`} className="font-medium hover:text-primary hover:underline">
              {name}
            </Link>{" "}
            <span className="text-muted-foreground">· {job.title}</span>
          </p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon className="size-3.5 shrink-0" aria-hidden /> <span className="truncate">{i.locationOrLink}</span>
          </p>
          <p className="text-xs text-muted-foreground">With {i.interviewerIds.map(userName).join(", ")}</p>
          {i.feedback.length ? (
            <ul className="mt-1 space-y-0.5 text-xs">
              {i.feedback.map((f) => (
                <li key={f.id}>
                  <span className="font-medium">{userName(f.authorId)}:</span> {REC[f.recommendation]} — <span className="text-muted-foreground">{f.notes}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={s.tone}>{s.label}</Badge>
            <Badge tone="outline" title="No calendar integration is connected; nothing was added to anyone's calendar.">
              <CalendarOff aria-hidden /> Calendar not connected
            </Badge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {isOpen(i) ? (
              <a href={`/employer/interviews/${i.id}/ics`} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-primary hover:bg-primary-soft">
                <Download className="size-3.5" aria-hidden /> .ics
              </a>
            ) : null}
            {canFeedback && i.status !== "cancelled" && isPast(i.scheduledAt) ? <FeedbackDialog id={i.id} candidateName={name} /> : null}
            {canManage && isOpen(i) ? <InterviewStatusActions id={i.id} /> : null}
          </div>
        </div>
      </li>
    );
  };

  const section = (title: string, description: string, items: Interview[]) =>
    items.length ? (
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-1">
          <ul className="divide-y divide-border">{items.map(row)}</ul>
        </CardContent>
      </Card>
    ) : null;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Get face time that counts"
        description="Schedule from a candidate's review page. Candidates confirm in-app. Calendar sync isn't connected — download .ics to add interviews yourself."
      />
      {all.length === 0 ? (
        <EmptyState icon={<CalendarDays />} title="No interviews yet" description="Open a shortlisted candidate and choose Schedule interview." />
      ) : (
        <>
          <MetricTileGrid>
            <MetricTile label="Upcoming" value={upcoming.length} sub="Proposed or confirmed" />
            <MetricTile label="Needs attention" value={attention.length} sub="Reschedule requested" alert={attention.length > 0} />
            <MetricTile label="Awaiting outcome" value={awaitingOutcome.length} sub="Add feedback" alert={awaitingOutcome.length > 0} />
            <MetricTile label="Past" value={past.length} sub="Most recent" />
          </MetricTileGrid>
          <div className="space-y-6">
            {section("Needs attention", "Candidates asked for a different time.", attention)}
            {section("Upcoming", "Proposed and confirmed interviews.", upcoming)}
            {section("Awaiting outcome", "These have happened. Add feedback and mark them completed.", awaitingOutcome)}
            {section("Past", "Most recent 20.", past)}
          </div>
        </>
      )}
    </>
  );
}
