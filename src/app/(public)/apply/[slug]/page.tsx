import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UserRound } from "lucide-react";
import { brand } from "@/config/brand";
import { ApplyAccountPrompt } from "@/components/apply/apply-account-prompt";
import { BetaApply } from "@/components/apply/beta-apply";
import { HostedApplyForm } from "@/components/apply/hosted-apply-form";
import { JobPublicSummary } from "@/components/jobs/job-public-summary";
import { Button } from "@/components/ui/button";
import { isBetaMode } from "@/server/beta/mode";
import { getSessionUser } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { getPublicJobBySlug } from "@/server/queries/hiring-data";
import { jobOpenForApplications } from "@/server/services/applications";
import { withCoverLetterQuestions } from "@/lib/forms/questions";

// Drafts are never public. The link only works after publication.
async function findJob(slug: string) {
  return getPublicJobBySlug(slug);
}

export async function generateMetadata({ params }: PageProps<"/apply/[slug]">): Promise<Metadata> {
  const job = (await findJob((await params).slug))?.job;
  return { title: job ? `Apply: ${job.title}` : "Job not found", robots: { index: false } };
}

export default async function ApplyPage({ params, searchParams }: PageProps<"/apply/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const advert = await findJob(slug);
  if (!advert) notFound();
  const { job } = advert;
  const org = { name: advert.orgName };
  const open = jobOpenForApplications(job);
  const session = await getSessionUser();
  const isCandidate = !!session?.user.candidateId;
  const beta = await isBetaMode();
  const returnPath = `/apply/${job.slug}`;
  const candidateId = session?.user.candidateId;
  let alreadyApplied = false;
  let profileResume: { fileName: string } | undefined;
  if (isCandidate && candidateId) {
    if (dataMode() === "demo") {
      const state = db();
      alreadyApplied = state.applications.some((application) => application.jobId === job.id && application.candidateId === candidateId);
      profileResume = state.candidates.find((candidate) => candidate.id === candidateId)?.resume;
    } else {
      const repo = getHiringRepo();
      const [own, candidate] = await Promise.all([repo.listApplications(job.orgId, { candidateId }), repo.getCandidate(candidateId)]);
      alreadyApplied = own.some((application) => application.jobId === job.id);
      profileResume = candidate?.resume;
    }
  }

  if (job.status !== "open") {
    return (
      <div className="rounded-2xl border border-border bg-surface p-8 text-center">
        <p className="text-sm font-medium text-primary">{org.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{job.title}</h1>
        <p className="mt-3 text-sm text-muted-foreground">This job is no longer accepting applications.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <JobPublicSummary job={job} orgName={org.name} />
      {!open.open ? (
        <p className="text-sm text-muted-foreground">{open.reason}</p>
      ) : !isCandidate ? (
        <ApplyAccountPrompt jobTitle={job.title} slug={job.slug} />
      ) : beta ? (
        <BetaApply
          slug={job.slug}
          jobId={job.id}
          jobTitle={job.title}
          orgName={org.name}
          questions={withCoverLetterQuestions(job.id, job.questions)}
          siteUrl={brand.siteUrl}
          source={typeof sp.source === "string" ? sp.source : undefined}
          signedIn
          alreadyApplied={alreadyApplied}
          savedResume={profileResume ? { fileName: profileResume.fileName } : null}
        />
      ) : (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary-soft p-3 text-sm">
            <span className="flex items-center gap-2">
              <UserRound className="size-4 text-primary" aria-hidden /> You&apos;re signed in. Apply with your saved profile instead of retyping it.
            </span>
            <Button asChild size="sm">
              <Link href={returnPath}>Apply with my profile</Link>
            </Button>
          </div>
          <h2 className="mb-1 text-lg font-semibold">Apply for this role</h2>
          <p className="mb-6 text-sm text-muted-foreground">Your saved profile is sent with this application. You do not need to finish every profile section first.</p>
          <HostedApplyForm
            slug={job.slug}
            jobId={job.id}
            questions={withCoverLetterQuestions(job.id, job.questions)}
            source={typeof sp.source === "string" ? sp.source : undefined}
            orgName={org.name}
            siteUrl={brand.siteUrl}
            mode="profile"
            savedResume={profileResume ? { fileName: profileResume.fileName } : null}
          />
        </div>
      )}
    </div>
  );
}
