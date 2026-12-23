import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { brand } from "@/config/brand";
import { HostedApplyForm } from "@/components/apply/hosted-apply-form";
import { PremiumGate } from "@/components/premium/premium-gate";
import { TwoWayFit } from "@/components/candidate/two-way-fit";
import { JobPublicSummary } from "@/components/jobs/job-public-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CANDIDATE_STAGE } from "@/lib/domain/labels";
import { prefillAnswers, withCoverLetterQuestions } from "@/lib/forms/questions";
import { formatDate } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";
import { hasPremium } from "@/server/premium/access";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrganisationBrief } from "@/server/queries/workplace";
import { jobOpenForApplications } from "@/server/services/applications";
import { jobFit } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "Job" };

export default async function CandidateJobPage({ params }: PageProps<"/candidate/jobs/[id]">) {
  const { id } = await params;
  const { user, candidate } = await requireCandidate();
  const premium = await hasPremium(user.id);
  const beta = await isBetaMode();
  const live = dataMode() === "supabase";
  const state = live ? null : db();
  const job = live ? await getHiringRepo().getJobById(id) : state!.jobs.find((j) => j.id === id);
  if (!job || job.status === "draft") notFound();
  const application = live
    ? (await getHiringRepo().listApplications(job.orgId, { candidateId: candidate.id, jobId: job.id }))[0]
    : state!.applications.find((a) => a.jobId === job.id && a.candidateId === candidate.id);
  const invited = live
    ? (await getHiringRepo().listInvitations({ candidateId: candidate.id })).some((i) => i.jobId === job.id)
    : state!.candidateInvitations.some((i) => i.jobId === job.id && i.candidateId === candidate.id);
  // Candidates can see listed jobs, plus unlisted ones they were invited to or already applied for.
  if (!(job.marketplaceVisible && job.status === "open") && !invited && !application) notFound();
  const orgName = live ? ((await loadOrganisationBrief(job.orgId))?.name ?? "Employer") : (state!.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer");
  const fit = jobFit(candidate, job);
  const open = jobOpenForApplications(job);

  return (
    <div className="space-y-6">
      <Link href="/candidate/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All jobs
      </Link>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-6">
          <JobPublicSummary job={job} orgName={orgName} />
          <TwoWayFit fit={fit} />
          {beta ? (
            <Button type="button" variant="secondary" size="sm" disabled>
              Jobs that match your skillset · Coming soon
            </Button>
          ) : premium ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/candidate/premium/matches">Jobs that match your skillset</Link>
            </Button>
          ) : (
            <PremiumGate title="Jobs that match your skillset" body="Premium looks at your skills, employment history, and experience, then targets jobs that match them. Your free fit summary above stays available." />
          )}
          {!application && open.open ? (
            <Card id="apply" className="scroll-mt-32">
              <CardHeader>
                <CardTitle>Apply with your profile</CardTitle>
                <CardDescription>We&apos;ve filled in what your profile already says. Check it and add anything missing.</CardDescription>
              </CardHeader>
              <CardContent>
                <HostedApplyForm
                  mode="profile"
                  slug={job.slug}
                  jobId={job.id}
                  questions={withCoverLetterQuestions(job.id, job.questions)}
                  orgName={orgName}
                  siteUrl={brand.siteUrl}
                  initialAnswers={prefillAnswers(job, job.questions, candidate)}
                  savedResume={candidate.resume ? { fileName: candidate.resume.fileName } : null}
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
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
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Interested?</CardTitle>
                <CardDescription>Applying takes a minute — your saved profile fills in most of the form. Applying is always free.</CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full">
                  <a href="#apply">Apply now</a>
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
