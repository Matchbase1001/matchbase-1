import type { Metadata } from "next";
import Link from "next/link";
import { CoverLetterGenerator } from "@/components/premium/cover-letter-generator";
import { PremiumGate } from "@/components/premium/premium-gate";
import { integrations } from "@/config/env";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { listBrowsableJobs } from "@/server/queries/candidate";
import { loadCandidateApplicationRows } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Cover letter generator" };

export default async function LettersPage() {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) {
    return <PremiumGate title="Cover letter generator" body="Premium generates a cover letter from your resume, with the job description in mind. Pasting or uploading a cover letter on an application stays free." />;
  }
  if (!candidate.resume) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Cover letter generator</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Upload a resume on your profile first. The generator writes from that resume and the job description.</p>
        <Link href="/candidate/profile" className="text-sm font-medium text-primary hover:underline">Upload a resume</Link>
      </div>
    );
  }
  const applications = await loadCandidateApplicationRows(candidate);
  const openJobs = await listBrowsableJobs(candidate);
  const jobs = [
    ...applications.map((row) => ({ id: row.jobId, title: row.jobTitle, orgName: row.orgName })),
    ...openJobs.filter((row) => !applications.some((application) => application.jobId === row.job.id)).map((row) => ({ id: row.job.id, title: row.job.title, orgName: row.orgName })),
  ];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Cover letter generator</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">This generates a cover letter from your resume, with the job description in mind. Edit it, copy it, and paste it into the cover letter section of the application.</p>
      </div>
      <CoverLetterGenerator jobs={jobs} aiReady={integrations.ai} />
    </div>
  );
}
