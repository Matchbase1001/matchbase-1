import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarClock, Inbox, MessageCircleQuestion, Send } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { candidateApplications } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "Today" };

/**
 * Today is a task home: what needs you, your next shift/interview and a few
 * shortcuts. The editable profile lives under Me → Profile and availability
 * under Me → Availability — they are not embedded here.
 */
export default async function CandidateToday() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const state = wf(db());
  const candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
  if (!candidate) redirect("/candidate/employee"); // employee-only users land on My Job

  const apps = candidateApplications(candidate);
  const active = apps.filter((a) => a.stage !== "closed" && a.stage !== "hired");
  const pending = state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending");
  const invitations = state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending");
  const nextInterview = apps.find((a) => a.nextInterview);
  const orgName = (id: string) => state.organisations.find((o) => o.id === id)?.name ?? "An employer";

  const employee = (state.employees ?? []).find((e) => e.userId === user.id && e.status === "active");
  const nextShift = employee
    ? (state.shiftAssignments ?? []).filter((a) => a.employeeId === employee.id && a.status === "confirmed" && new Date(a.endsAt) > new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]
    : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title={`Today`} description={`What's next for you, ${candidate.preferredName || candidate.fullName.split(" ")[0]}.`} />

      {pending.length ? (
        <Card className="border-warning-fg/30 bg-warning-bg/40">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning-fg">
              <MessageCircleQuestion className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{pending.length === 1 ? `${orgName(pending[0]!.orgId)} has a quick question` : `${pending.length} quick questions from employers`}</p>
              <p className="truncate text-sm text-muted-foreground">{pending[0]!.question}</p>
            </div>
            <Button asChild>
              <Link href="/candidate/messages?view=hiring">
                Answer now <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Send />} label="Active applications" value={active.length} href="/candidate/applications" />
        <Stat icon={<CalendarClock />} label="Upcoming interviews" value={apps.filter((a) => a.nextInterview).length} href="/candidate/applications" />
        <Stat icon={<Inbox />} label="New invitations" value={invitations.length} href="/candidate/invitations" />
        <Stat icon={<CalendarClock />} label={employee ? "Next shift" : "My Job"} value={nextShift ? new Date(nextShift.startsAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) : employee ? "None rostered" : "—"} href="/candidate/employee?view=schedule" />
      </div>

      {nextInterview?.nextInterview ? (
        <Card><CardContent className="p-5">
          <p className="font-semibold">Next interview</p>
          <p className="text-sm text-muted-foreground">{nextInterview.jobTitle} · {nextInterview.orgName} · {new Date(nextInterview.nextInterview.at).toLocaleString("en-AU")}</p>
          <p className="mt-2 text-sm"><Link href="/candidate/applications" className="font-medium text-primary hover:underline">View application</Link></p>
        </CardContent></Card>
      ) : null}

      <Card><CardContent className="p-5">
        <p className="font-semibold">Shortcuts</p>
        <p className="mt-2 flex flex-wrap gap-3 text-sm">
          <Link href="/candidate/jobs" className="font-medium text-primary hover:underline">Find work</Link>
          {employee ? <Link href="/candidate/employee?view=requests" className="font-medium text-primary hover:underline">Request leave or extra hours</Link> : null}
          {employee ? <Link href="/candidate/employee?view=employment" className="font-medium text-primary hover:underline">Check pay</Link> : null}
          <Link href="/candidate/profile" className="font-medium text-primary hover:underline">My profile</Link>
          <Link href="/candidate/availability" className="font-medium text-primary hover:underline">My availability</Link>
        </p>
      </CardContent></Card>
    </div>
  );
}

function Stat({ icon, label, value, href }: { icon: ReactNode; label: string; value: ReactNode; href: string }) {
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
