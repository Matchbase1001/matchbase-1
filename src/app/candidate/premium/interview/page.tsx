import type { Metadata } from "next";
import { InterviewReply, InterviewStarter } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { requireCandidate } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadCandidateApplicationRows, loadCandidateJob } from "@/server/queries/hiring-data";
import { hasPremium } from "@/server/premium/access";
import { listInterviews } from "@/server/premium/store";

export const metadata: Metadata = { title: "Interview practice" };

export default async function InterviewPage({ searchParams }: { searchParams: Promise<{ session?: string; job?: string }> }) {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return <PremiumGate title="Interview preparation" body="Practice questions taken from a job’s requirements, then review feedback on what you wrote. This does not predict an interview result." />;
  const sp = await searchParams;
  const sessions = await listInterviews(candidate.id);
  const current = sessions.find((row) => row.id === sp.session);
  const jobs =
    dataMode() === "supabase"
      ? (await Promise.all((await loadCandidateApplicationRows(candidate)).map(async (row) => (await loadCandidateJob(candidate.id, row.jobId))?.job ?? null))).filter((job) => job != null)
      : db().applications.filter((row) => row.candidateId === candidate.id).map((row) => db().jobs.find((job) => job.id === row.jobId)).filter((job) => job != null);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Interview practice</h1>
      <p className="max-w-2xl text-sm text-muted-foreground">Questions come from the job’s saved requirements. Feedback is written only when an AI provider is configured, and it does not assess your personality.</p>
      <div className="flex flex-wrap gap-2">
        <InterviewStarter />
        {jobs.slice(0, 6).map((job) => (
          <InterviewStarter key={job.id} jobId={job.id} label={job.title} />
        ))}
      </div>
      {current ? (
        <section className="space-y-3 rounded-xl border border-border p-4">
          <h2 className="font-semibold">{current.title}</h2>
          <ol className="space-y-3 text-sm">
            {current.turns.map((turn) => (
              <li key={turn.id}>
                <p className="font-medium">{turn.role === "interviewer" ? "Interviewer" : "You"}</p>
                <p className="whitespace-pre-wrap">{turn.text}</p>
                {turn.feedback ? <p className="mt-1 text-muted-foreground">{turn.feedback}</p> : null}
              </li>
            ))}
          </ol>
          <InterviewReply sessionId={current.id} />
        </section>
      ) : null}
      <ul className="space-y-2 text-sm">
        {sessions.map((session) => (
          <li key={session.id}><a className="text-primary hover:underline" href={`/candidate/premium/interview?session=${session.id}`}>{session.title}</a></li>
        ))}
      </ul>
    </div>
  );
}
