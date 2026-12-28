import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ApplyNowButton } from "@/components/apply/apply-wizard";
import { PremiumGate } from "@/components/premium/premium-gate";
import { JobPublicSummary } from "@/components/jobs/job-public-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CANDIDATE_STAGE } from "@/lib/domain/labels";
import { prefillAnswers } from "@/lib/forms/questions";
import { formatDate } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";
import { hasPremium } from "@/server/premium/access";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadCandidateJob } from "@/server/queries/hiring-data";
import { jobOpenForApplications } from "@/server/services/applications";

export const metadata: Metadata = { title: "Job" };

export default async function CandidateJobPage({ params }: PageProps<"/candidate/jobs/[id]">) {
  const { id } = await params;
  const { user, candidate } = await requireCandidate();
  const premium = await hasPremium(user.id);
  const beta = await isBetaMode();
  const live = dataMode() === "supabase";
  const state = live ? null : db();
  const visible = await loadCandidateJob(candidate.id, id);
  if (!visible) notFound();
  const { job, orgName } = visible;
  const application = live
    ? (await getHiringRepo().listApplications(job.orgId, { candidateId: candidate.id, jobId: job.id }))[0]
    : state!.applications.find((a) => a.jobId === job.id && a.candidateId === candidate.id);
  const open = jobOpenForApplications(job);
  const canApply = !application && open.open;
  const applyProps = {
    job,
    orgName,
    questions: job.questions,
    initialAnswers: prefillAnswers(job, job.questions, candidate),
    savedResume: candidate.resume ? { fileName: candidate.resume.fileName } : null,
  };

  return (
    <div className="space-y-6">
      <Link href="/candidate/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All jobs
      </Link>
      <div className={application || !open.open ? "grid gap-6 lg:grid-cols-[1fr_380px]" : "grid gap-6"}>
        <div className="min-w-0 space-y-6">
          <JobPublicSummary job={job} orgName={orgName} action={canApply ? <ApplyNowButton {...applyProps} /> : null} />
          {beta ? null : premium ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={`/candidate/premium/match/${job.id}`}>Open match insight</Link>
            </Button>
          ) : (
            <PremiumGate title="AI match insights" body="Unlock a documented breakdown of how your experience lines up with this job." />
          )}
          {canApply ? <ApplyNowButton className="w-full" {...applyProps} /> : null}
        </div>
        {application || !open.open ? (
          <div className="lg:sticky lg:top-32 lg:self-start">
            {application ? (
              <Card>
                <CardHeader>
                  <CardTitle>You applied</CardTitle>
                  <CardDescription>On {formatDate(application.appliedAt)}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Badge tone={CANDIDATE_STAGE[application.stage].tone}>{CANDIDATE_STAGE[application.stage].label}</Badge>
                  <p className="text-sm text-muted-foreground">{CANDIDATE_STAGE[application.stage].hint}</p>
                  <Button asChild variant="secondary" size="sm">
                    <Link href="/candidate/applications">View applications</Link>
                  </Button>
                </CardContent>
              </Card>
            ) : !open.open ? (
              <Card>
                <CardContent className="p-5 text-sm text-muted-foreground">{open.reason}</CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
