import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, MessageCircleQuestion } from "lucide-react";
import { PremiumGate } from "@/components/premium/premium-gate";
import { WithdrawButton } from "@/components/candidate/candidate-actions";
import { CandidateInterviewResponse } from "@/components/interviews/interview-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { CANDIDATE_STAGE } from "@/lib/domain/labels";
import { formatDate, formatDateTime } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";
import { hasPremium } from "@/server/premium/access";
import { loadCandidateApplicationRows } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Applications" };

const INTERVIEW_FORMAT: Record<string, string> = { video: "Video call", phone: "Phone", onsite: "In person" };

export default async function CandidateApplicationsPage() {
  const { user, candidate } = await requireCandidate();
  const premium = await hasPremium(user.id);
  const beta = await isBetaMode();
  const apps = await loadCandidateApplicationRows(candidate);

  return (
    <>
      <SectionSubnav
        label="Find work"
        items={[
          { href: "/candidate/jobs", label: "Jobs" },
          { href: "/candidate/applications", label: "Applications" },
          { href: "/candidate/invitations", label: "Invitations" },
          { href: "/candidate/auto-apply", label: "Application assistant" },
        ]}
      />
      {beta ? (
        <p className="mb-4 text-sm">
          <button type="button" disabled className="cursor-not-allowed font-medium text-muted-foreground/50">
            Cover letter generator · Coming soon
          </button>
        </p>
      ) : premium ? (
        <p className="mb-4 text-sm"><Link href="/candidate/premium/letters" className="font-medium text-primary hover:underline">Open Cover letter generator</Link></p>
      ) : (
        <div className="mb-4">
          <PremiumGate title="Cover letter generator" body="Premium generates a cover letter from your resume for a job. You can still paste or upload a cover letter when you apply." />
        </div>
      )}
      <PageHeader eyebrow="Job search" title="Track every application" description="Where each one sits. Employers make every decision — nothing is rejected automatically." />
      {apps.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="When you apply for a job, you can follow its progress here."
          action={
            <Button asChild size="sm">
              <Link href="/candidate/jobs">Browse jobs</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {apps.map((a) => {
            const s = CANDIDATE_STAGE[a.stage];
            const active = a.stage !== "closed" && a.stage !== "hired";
            return (
              <li key={a.id} className="rounded-xl border border-border bg-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/candidate/jobs/${a.jobId}`} className="text-[15px] font-semibold hover:underline">
                      {a.jobTitle}
                    </Link>
                    <p className="text-[13px] text-muted-foreground">
                      {a.orgName} · {a.location} · applied {formatDate(a.appliedAt)}
                    </p>
                  </div>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{s.hint}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {a.pendingQuestions ? (
                    <Button asChild size="sm">
                      <Link href="/candidate/messages">
                        <MessageCircleQuestion /> Answer {a.pendingQuestions === 1 ? "1 question" : `${a.pendingQuestions} questions`}
                      </Link>
                    </Button>
                  ) : null}
                  {active ? <WithdrawButton applicationId={a.id} jobTitle={a.jobTitle} /> : null}
                </div>
                {a.nextInterview ? (
                  <div className="mt-3 flex flex-col gap-3 rounded-lg bg-primary-soft/60 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-[13px]">
                      <p className="flex items-center gap-1.5 font-medium text-primary">
                        <CalendarClock className="size-4" aria-hidden />
                        {a.nextInterview.status === "proposed" ? "Interview proposed" : a.nextInterview.status === "confirmed" ? "Interview confirmed" : "You asked to reschedule"}
                      </p>
                      <p className="text-muted-foreground">
                        {formatDateTime(a.nextInterview.at, a.nextInterview.timezone)} · {a.nextInterview.durationMinutes} min · {INTERVIEW_FORMAT[a.nextInterview.format] ?? a.nextInterview.format} ·{" "}
                        {a.nextInterview.location}
                      </p>
                    </div>
                    {a.nextInterview.status !== "reschedule_requested" ? <CandidateInterviewResponse id={a.nextInterview.id} status={a.nextInterview.status} /> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
