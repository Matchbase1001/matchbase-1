import type { Metadata } from "next";
import Link from "next/link";
import { ResumeBuilder } from "@/components/premium/resume-builder";
import { PremiumGate } from "@/components/premium/premium-gate";
import { integrations } from "@/config/env";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { readCandidateResumeText } from "@/server/premium/resume-file";
import { listBrowsableJobs } from "@/server/queries/candidate";
import { loadCandidateApplicationRows } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Resume Builder" };

export default async function PremiumResumePage() {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) {
    return <PremiumGate title="Resume Builder" body="AI reads the resume you uploaded and critiques it against a job. Your uploaded resume stays free on your profile." />;
  }
  if (!candidate.resume) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Resume Builder</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Upload a resume on your profile first. Resume Builder reads that file and critiques it against a job.</p>
        <Link href="/candidate/profile" className="text-sm font-medium text-primary hover:underline">Upload a resume</Link>
      </div>
    );
  }
  const extracted = await readCandidateResumeText(candidate);
  const applications = await loadCandidateApplicationRows(candidate);
  const openJobs = await listBrowsableJobs(candidate);
  const jobs = [
    ...applications.map((row) => ({ id: row.jobId, title: row.jobTitle, orgName: row.orgName })),
    ...openJobs.filter((row) => !applications.some((application) => application.jobId === row.job.id)).map((row) => ({ id: row.job.id, title: row.job.title, orgName: row.orgName })),
  ];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Resume Builder</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">AI reads the resume you uploaded and gives advice based on how relevant it is to the job description and position. Keep the resume open here, then make your own edits outside Matchbase.</p>
      </div>
      <ResumeBuilder
        jobs={jobs}
        resume={{ fileName: candidate.resume.fileName, mimeType: candidate.resume.mimeType }}
        previewText={extracted?.text ?? ""}
        aiReady={integrations.ai}
      />
    </div>
  );
}
