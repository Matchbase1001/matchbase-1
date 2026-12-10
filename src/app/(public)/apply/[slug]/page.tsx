import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UserRound } from "lucide-react";
import { brand } from "@/config/brand";
import { BetaApply } from "@/components/apply/beta-apply";
import { HostedApplyForm } from "@/components/apply/hosted-apply-form";
import { JobPublicSummary } from "@/components/jobs/job-public-summary";
import { Button } from "@/components/ui/button";
import { isBetaMode } from "@/server/beta/mode";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { jobOpenForApplications } from "@/server/services/applications";

function findJob(slug: string) {
  const job = db().jobs.find((j) => j.slug === slug);
  // Drafts are never public. The link only works after publication.
  return job && job.status !== "draft" ? job : undefined;
}

export async function generateMetadata({ params }: PageProps<"/apply/[slug]">): Promise<Metadata> {
  const job = findJob((await params).slug);
  return { title: job ? `Apply: ${job.title}` : "Job not found", robots: { index: false } };
}

export default async function ApplyPage({ params, searchParams }: PageProps<"/apply/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const job = findJob(slug);
  if (!job) notFound();
  const state = db();
  const org = state.organisations.find((o) => o.id === job.orgId)!;
  const open = jobOpenForApplications(job);
  const session = await getSessionUser();
  const isCandidate = !!session?.user.candidateId;
  const beta = await isBetaMode();
  const returnPath = beta ? `/apply/${job.slug}` : `/candidate/jobs/${job.id}`;
  const alreadyApplied = Boolean(isCandidate && state.applications.some((application) => application.jobId === job.id && application.candidateId === session?.user.candidateId));
  const profileResume = isCandidate ? state.candidates.find((candidate) => candidate.id === session?.user.candidateId)?.resume : undefined;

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
      {beta ? null : (
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <Link href="/">Explore Matchbase</Link>
        </Button>
        {isCandidate ? (
          <Button asChild>
            <Link href={returnPath}>Apply with my profile</Link>
          </Button>
        ) : (
          <>
            <Button asChild>
              <Link href={`/signup?next=${encodeURIComponent(returnPath)}`}>Create an account</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href={`/login?next=${encodeURIComponent(returnPath)}`}>Sign in</Link>
            </Button>
          </>
        )}
      </div>
      )}
      {beta ? (
        !open.open ? (
          <p className="text-sm text-muted-foreground">{open.reason}</p>
        ) : (
        <BetaApply
          slug={job.slug}
          jobId={job.id}
          jobTitle={job.title}
          orgName={org.name}
          questions={job.questions}
          siteUrl={brand.siteUrl}
          source={typeof sp.source === "string" ? sp.source : undefined}
          signedIn={isCandidate}
          alreadyApplied={alreadyApplied}
          savedResume={profileResume ? { fileName: profileResume.fileName } : null}
        />
        )
      ) : (
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-8">
        {!open.open ? (
          <p className="text-sm text-muted-foreground">{open.reason}</p>
        ) : (
          <>
            {isCandidate ? (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary-soft p-3 text-sm">
                <span className="flex items-center gap-2">
                  <UserRound className="size-4 text-primary" aria-hidden /> You&apos;re signed in. Apply with your saved profile instead of retyping it.
                </span>
                <Button asChild size="sm">
                  <Link href={returnPath}>Apply with my profile</Link>
                </Button>
              </div>
            ) : null}
            <h2 className="mb-1 text-lg font-semibold">Apply for this role</h2>
            <p className="mb-6 text-sm text-muted-foreground">
              Apply on this page, or create a free profile. Signing in brings you back to this vacancy so the application stays with {org.name}.
            </p>
            <HostedApplyForm slug={job.slug} jobId={job.id} questions={job.questions} source={typeof sp.source === "string" ? sp.source : undefined} orgName={org.name} siteUrl={brand.siteUrl} />
          </>
        )}
      </div>
      )}
    </div>
  );
}
