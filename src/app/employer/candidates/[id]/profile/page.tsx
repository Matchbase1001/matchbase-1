import type { Metadata } from "next";
import Link from "next/link";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { WorkPassportSummary } from "@/components/candidate/work-passport-summary";
import { ConfirmEmployment } from "@/components/employer/confirm-employment";
import { ResumeButton } from "@/components/applications/resume-button";
import { employerNameMatches } from "@/lib/profile/passport";
import { formatDate } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { getWorkforceRepo } from "@/server/db";
import { loadApplicationReview } from "@/server/queries/hiring-data";
import { resumeFor } from "@/server/queries/resume";

export const metadata: Metadata = { title: "Matchbase profile" };

export default async function ApplicantProfilePage({ params }: PageProps<"/employer/candidates/[id]/profile">) {
  const { id } = await params;
  const ctx = await requireEmployer("applications:view");
  const review = await loadApplicationReview(ctx, id);
  const { application: app, job, candidate } = review;
  const resume = resumeFor(app, candidate);
  const employees = await getWorkforceRepo().listEmployees(ctx.org.id);
  const employed = employees.some((employee) => employee.candidateId === candidate.id && employee.status === "active");
  const roles = employed
    ? candidate.experience
        .filter((entry) => employerNameMatches(ctx.org.name, entry.employer))
        .map((entry) => ({
          id: entry.id,
          title: entry.title,
          employer: entry.employer,
        }))
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            Application for {job.title}. This is the latest profile, separate from the answers submitted on {formatDate(app.appliedAt)}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/employer/candidates/${app.id}`} className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3 text-sm font-medium hover:bg-neutral-bg">
            Back to application
          </Link>
          <ResumeButton
            candidateName={candidate.fullName}
            resume={
              resume
                ? {
                    fileName: resume.doc.fileName,
                    details: `uploaded ${formatDate(resume.doc.uploadedAt)}`,
                    href: resume.stored ? `/employer/candidates/${app.id}/resume` : undefined,
                    pdf: resume.doc.mimeType === "application/pdf",
                  }
                : null
            }
          />
        </div>
      </div>
      <WorkPassportSummary experience={candidate.experience} identity={candidate.identityVerification} />
      <CandidateProfileView
        candidate={candidate}
        email={candidate.email}
        photoUrl={candidate.photo ? `/employer/candidates/${app.id}/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
        coverImageUrl={candidate.cover?.kind === "upload" ? `/employer/candidates/${app.id}/cover?v=${encodeURIComponent(candidate.cover.uploadedAt)}` : undefined}
        messageApplicationId={app.id}
      />
      <ConfirmEmployment candidateId={candidate.id} roles={roles} />
    </div>
  );
}
