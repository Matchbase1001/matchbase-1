import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ResumeEditor } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { resumeById } from "@/server/premium/store";

export const metadata: Metadata = { title: "Edit resume" };

export default async function ResumeEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return <PremiumGate title="AI Resume Builder" body="Premium keeps each resume version under your account." />;
  const { id } = await params;
  const resume = await resumeById(id, candidate.id);
  if (!resume || resume.userId !== user.id) notFound();
  const stale = !resume.customised && resume.sourceProfileUpdatedAt && resume.sourceProfileUpdatedAt < candidate.profileUpdatedAt;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{resume.name}</h1>
        <Link href={`/candidate/premium/resume/${resume.id}/pdf`} className="text-sm font-medium text-primary hover:underline">Download PDF</Link>
      </div>
      {resume.customised ? <p className="text-sm text-muted-foreground">You have edited this resume. Refresh from profile is blocked so those edits stay.</p> : null}
      {stale ? <p className="text-sm text-muted-foreground">Your profile changed after this copy. Refresh from profile is available because you have not edited it.</p> : null}
      <ResumeEditor id={resume.id} name={resume.name} summary={resume.summary} sections={resume.sections} templateId={resume.templateId} />
    </div>
  );
}
