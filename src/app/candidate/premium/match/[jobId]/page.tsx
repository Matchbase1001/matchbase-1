import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExplainMatchButton, MatchNoteForm, TailorButton } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { scorePremiumMatch } from "@/lib/premium/match-score";
import { requireCandidate } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { hasPremium } from "@/server/premium/access";
import { listMatchNotes } from "@/server/premium/store";

export const metadata: Metadata = { title: "Match insight" };

export default async function MatchPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { user, candidate } = await requireCandidate();
  const { jobId } = await params;
  const job = dataMode() === "supabase" ? await getHiringRepo().getJobById(jobId) : db().jobs.find((item) => item.id === jobId);
  if (!job || job.status === "draft") notFound();
  if (!(await hasPremium(user.id))) {
    return <PremiumGate title="AI match insights" body="Unlock a documented breakdown of how your saved experience lines up with this job. The percentage is calculated from your profile and the job, not invented to look attractive." />;
  }
  const score = scorePremiumMatch(candidate, job);
  const notes = await listMatchNotes(candidate.id, jobId);
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground"><Link href={`/candidate/jobs/${job.id}`} className="text-primary">Back to {job.title}</Link></p>
      <h1 className="text-2xl font-semibold">{score.percent === null ? "Not enough overlapping information to score" : `${score.percent}% match`}</h1>
      <p className="text-sm text-muted-foreground">Method {score.method}. Categories without comparable data are left out of the percentage. This is not a promise of an interview or a job.</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {score.categories.map((category) => (
          <li key={category.key} className="rounded-lg border border-border p-3 text-sm">
            <p className="font-medium">{category.label}</p>
            <p className="text-muted-foreground">{category.score === null ? "Not scored" : `${category.score}/100`} · weight {category.weight}</p>
            <p className="mt-1">{category.detail}</p>
          </li>
        ))}
      </ul>
      <ExplainMatchButton jobId={job.id} />
      <TailorButton jobId={job.id} />
      <section className="space-y-2">
        <h2 className="font-semibold">Correct a reading</h2>
        {notes.map((note) => <p key={note.id} className="text-sm text-muted-foreground">{note.note}</p>)}
        <MatchNoteForm jobId={job.id} />
      </section>
    </div>
  );
}
