import type { Metadata } from "next";
import Link from "next/link";
import { LetterForm } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { listLetters } from "@/server/premium/store";

export const metadata: Metadata = { title: "Cover letters" };

export default async function LettersPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return <PremiumGate title="AI cover letters" body="Draft a letter from your profile and a job, then edit it before you use it. Generating the prose needs an AI provider." />;
  const jobId = (await searchParams).job;
  const letters = await listLetters(candidate.id);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <h1 className="text-2xl font-semibold">Cover letters</h1>
        <p className="mt-2 text-sm text-muted-foreground">Generate uses only your saved profile and, when you pass a job, that job’s text. You can edit the draft before saving.</p>
        <div className="mt-4"><LetterForm jobId={jobId} /></div>
      </div>
      <ul className="space-y-3">
        {letters.map((letter) => (
          <li key={letter.id} className="rounded-lg border border-border p-3">
            <p className="font-medium">{letter.name}</p>
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">{letter.body || "No prose yet. Generate needs an AI provider."}</p>
            <Link href={`/candidate/premium/letters/${letter.id}/pdf`} className="mt-2 inline-block text-sm font-medium text-primary">Download PDF</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
