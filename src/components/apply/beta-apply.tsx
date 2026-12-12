"use client";

import { useState } from "react";
import Link from "next/link";
import type { ApplicationQuestion } from "@/lib/domain/types";
import { HostedApplyForm } from "@/components/apply/hosted-apply-form";
import { Button } from "@/components/ui/button";

/** Private beta apply gate. Guests create an account and come back to this listing. */
export function BetaApply({
  slug,
  jobId,
  jobTitle,
  orgName,
  questions,
  siteUrl,
  source,
  signedIn,
  alreadyApplied,
  savedResume = null,
}: {
  slug: string;
  jobId: string;
  jobTitle: string;
  orgName: string;
  questions: ApplicationQuestion[];
  siteUrl: string;
  source?: string;
  signedIn: boolean;
  alreadyApplied: boolean;
  /** Resume stored on the signed-in candidate's profile. */
  savedResume?: { fileName: string } | null;
}) {
  const [step, setStep] = useState<"start" | "account" | "form">(alreadyApplied ? "form" : "start");
  const [submitted, setSubmitted] = useState(false);
  const returnPath = `/apply/${slug}`;
  const signup = `/signup?next=${encodeURIComponent(returnPath)}`;
  const login = `/login?next=${encodeURIComponent(returnPath)}`;

  if (!signedIn) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-8">
        {step === "start" ? (
          <Button type="button" className="w-full sm:w-auto" onClick={() => setStep("account")}>
            Apply now
          </Button>
        ) : (
          <div className="space-y-4">
            <p className="text-sm font-medium">Create a Matchbase account to apply for this position.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button asChild className="w-full sm:w-auto">
                <Link href={signup}>Create account</Link>
              </Button>
              <Button asChild variant="secondary" className="w-full sm:w-auto">
                <Link href={login}>Already have an account? Log in</Link>
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="space-y-4 rounded-2xl border border-positive-fg/30 bg-positive-bg/50 p-5 shadow-xs sm:p-8" role="status">
        <p className="text-lg font-semibold text-positive-fg">Congratulations! Your application has been successfully submitted.</p>
        <p className="text-sm">
          Your application for {jobTitle} at {orgName} has been received. You can now complete your Matchbase profile and availability to help employers understand more about you.
        </p>
        <p className="text-sm text-muted-foreground">You can finish these later. Your application is already submitted.</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button asChild>
            <Link href="/candidate/applications">View your application</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/candidate/profile">Complete your profile</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/candidate/availability">Set your availability</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (alreadyApplied) {
    return (
      <div className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-8">
        <p className="text-sm font-medium">You have already applied for this job.</p>
        <Button asChild variant="secondary">
          <Link href="/candidate/applications">View your application</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-8">
      {step === "start" ? (
        <Button type="button" className="w-full sm:w-auto" onClick={() => setStep("form")}>
          Apply now
        </Button>
      ) : (
        <>
          <h2 className="mb-1 text-lg font-semibold">Apply for this role</h2>
          <p className="mb-6 text-sm text-muted-foreground">Your saved profile is sent with this application. You do not need to finish every profile section first.</p>
          <HostedApplyForm slug={slug} jobId={jobId} questions={questions} source={source} orgName={orgName} siteUrl={siteUrl} mode="profile" savedResume={savedResume} journey={{ jobTitle }} onSuccess={() => setSubmitted(true)} />
        </>
      )}
    </div>
  );
}
