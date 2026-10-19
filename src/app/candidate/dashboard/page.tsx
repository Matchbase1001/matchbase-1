import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, CalendarClock, Eye, EyeOff, Inbox, MessageCircleQuestion, Send } from "lucide-react";
import { AvailabilityPanel } from "@/components/candidate/availability-panel";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { FreshnessBadge } from "@/components/matching/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { freshness } from "@/lib/domain/freshness";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { candidateApplications } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "My Dashboard" };

export default async function CandidateDashboard() {
  const { candidate, user } = await requireCandidate();
  const state = db();
  const apps = candidateApplications(candidate);
  const active = apps.filter((a) => a.stage !== "closed" && a.stage !== "hired");
  const pending = state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending");
  const invitations = state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending");
  const interviews = apps.filter((a) => a.nextInterview);
  const orgName = (id: string) => state.organisations.find((o) => o.id === id)?.name ?? "An employer";
  const visible = candidate.marketplace.discoverable && !candidate.marketplace.paused;
  const avFresh = freshness(candidate.availabilityUpdatedAt, "availability");
  const shareApps = active.map((a) => ({ id: a.id, label: `${a.jobTitle} · ${a.orgName}` }));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Send />} label="Active applications" value={active.length} href="/candidate/applications" />
        <Stat icon={<CalendarClock />} label="Upcoming interviews" value={interviews.length} href="/candidate/applications" />
        <Stat icon={<Inbox />} label="New invitations" value={invitations.length} href="/candidate/invitations" />
        <Stat icon={visible ? <Eye /> : <EyeOff />} label="Marketplace" value={visible ? "Visible" : candidate.marketplace.discoverable ? "Paused" : "Hidden"} href="/candidate/privacy" />
      </div>

      <div>
        <Button asChild>
          <Link href="/candidate/dashboard/preview">
            <Eye /> Preview Profile
          </Link>
        </Button>
      </div>
      <CandidateProfileView
        candidate={candidate}
        email={candidate.email}
        photoUrl={candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
        demo={user.isDemo}
        editable
        messageHref="/candidate/messages"
      />

      <section id="availability" className="scroll-mt-28 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">Availability</h2>
          <FreshnessBadge status={avFresh.status} label={avFresh.label} />
        </div>
        <AvailabilityPanel key={candidate.availabilityUpdatedAt} initial={candidate.availability} applications={shareApps} />
      </section>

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
