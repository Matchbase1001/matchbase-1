import type { Metadata } from "next";
import Link from "next/link";
import { InterviewHub, InterviewSimulation } from "@/components/premium/interview-practice";
import { integrations } from "@/config/env";
import { requireCandidate } from "@/server/auth/session";
import { interviewQuotaStatus } from "@/server/actions/premium";
import { loadCandidateApplicationRows } from "@/server/queries/hiring-data";
import { listInterviews } from "@/server/premium/store";

export const metadata: Metadata = { title: "Interview practice" };

export default async function InterviewPracticePage({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const { candidate } = await requireCandidate();
  const sp = await searchParams;
  const applications = await loadCandidateApplicationRows(candidate);
  const quota = await interviewQuotaStatus();
  const sessions = await listInterviews(candidate.id);
  const current = sessions.find((row) => row.id === sp.session && row.candidateId === candidate.id);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Interview practice</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Practise after you apply. Every candidate gets 3 free interview practices per day. After that, Matchbase Premium is required.</p>
      </div>
      {current ? <InterviewSimulation session={current} /> : null}
      {!applications.length ? (
        <div className="rounded-xl border border-border p-5">
          <p className="font-medium">No applications yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Interview practice opens after you apply to a job.</p>
          <Link href="/candidate/jobs" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">Find work</Link>
        </div>
      ) : (
        <InterviewHub
          jobs={applications.map((row) => ({ jobId: row.jobId, jobTitle: row.jobTitle, orgName: row.orgName }))}
          remaining={quota.remaining}
          premium={quota.premium}
          aiReady={integrations.ai}
        />
      )}
      {sessions.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Previous practice</h2>
          <ul className="space-y-1 text-sm">
            {sessions.map((session) => (
              <li key={session.id}><Link href={`/candidate/interview?session=${session.id}`} className="text-primary hover:underline">{session.title}</Link></li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
