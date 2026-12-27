"use client";

import Link from "next/link";
import type { ApplicationQuestion, Job } from "@/lib/domain/types";
import { ApplyAccountPrompt } from "@/components/apply/apply-account-prompt";
import { ApplyNowButton } from "@/components/apply/apply-wizard";
import { Button } from "@/components/ui/button";

/** Private beta apply gate. Guests create an account and come back to this listing. */
export function BetaApply({
  job,
  slug,
  jobTitle,
  orgName,
  questions,
  signedIn,
  alreadyApplied,
  savedResume = null,
}: {
  job: Job;
  slug: string;
  jobTitle: string;
  orgName: string;
  questions: ApplicationQuestion[];
  signedIn: boolean;
  alreadyApplied: boolean;
  /** Resume stored on the signed-in candidate's profile. */
  savedResume?: { fileName: string } | null;
}) {
  if (!signedIn) {
    return <ApplyAccountPrompt jobTitle={jobTitle} slug={slug} />;
  }

  if (alreadyApplied) {
    return (
      <div className="space-y-3 rounded-3xl border border-card-border bg-surface shadow-card p-5 shadow-xs sm:p-8">
        <p className="text-sm font-medium">You have already applied for this job.</p>
        <Button asChild variant="secondary">
          <Link href="/candidate/applications">View your application</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-card-border bg-surface shadow-card p-5 shadow-xs sm:p-8">
      <ApplyNowButton job={job} orgName={orgName} questions={questions} savedResume={savedResume} />
    </div>
  );
}
