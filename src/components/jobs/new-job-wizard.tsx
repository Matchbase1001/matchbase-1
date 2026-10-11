"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, FileText, Rocket, Save } from "lucide-react";
import type { Requirement } from "@/lib/domain/types";
import type { JobDetailsInput } from "@/lib/jobs/schema";
import { createJob } from "@/server/actions/jobs";
import { checkCriterionText } from "@/lib/fairness/guard";
import { ARRANGEMENT_LABELS, CRITERION_TYPE_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { JobDetailsForm } from "./job-details-form";
import { cleanDetails } from "./job-details-editor";
import { RequirementsEditor, type RequirementIssueLike } from "./requirements-editor";

const STEPS = ["Job details", "Requirements", "Review & publish"] as const;

function detailProblems(v: JobDetailsInput): string[] {
  const p: string[] = [];
  if (v.title.trim().length < 3) p.push("Enter a job title.");
  if (v.description.trim().length < 20) p.push("Describe the role in at least 20 characters.");
  if (Number(v.salaryMax) < Number(v.salaryMin)) p.push("Maximum pay must be at least the minimum.");
  if (Number(v.hoursMax) < Number(v.hoursMin)) p.push("Maximum weekly hours must be at least the minimum.");
  if (Number(v.positions) < 1) p.push("Positions must be at least 1.");
  for (const issue of [v.title, v.description].flatMap(checkCriterionText)) p.push(issue.message);
  return p;
}

export function NewJobWizard({
  initialDetails,
  initialRequirements,
  canPublish,
  copiedFrom,
}: {
  initialDetails: JobDetailsInput;
  initialRequirements: Requirement[];
  canPublish: boolean;
  copiedFrom?: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState(initialDetails);
  const [reqs, setReqs] = useState(initialRequirements);
  const [issues, setIssues] = useState<RequirementIssueLike[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, start] = useTransition();

  const ctx = {
    currency: details.currency,
    period: details.period,
    country: details.country,
    location: { lat: Number(details.lat), lng: Number(details.lng), label: details.locationLabel },
    salaryMin: Number(details.salaryMin),
    salaryMax: Number(details.salaryMax),
  };
  const essentials = reqs.filter((r) => r.kind === "essential");
  const preferred = reqs.filter((r) => r.kind === "preferred");

  const go = (to: number) => {
    if (to > 0) {
      const p = detailProblems(details);
      setProblems(p);
      if (p.length) {
        setStep(0);
        return;
      }
    }
    setStep(to);
    window.scrollTo({ top: 0 });
  };

  const submit = (publish: boolean) =>
    start(async () => {
      const res = await createJob(
        cleanDetails(details),
        reqs.map((r, i) => ({ ...r, order: i })),
        publish,
      );
      if (!res.ok) {
        setIssues(res.issues ?? []);
        if (res.issues?.length) setStep(1);
        toast.error(res.error);
        return;
      }
      toast.success(publish ? "Job published. Share the application form to start receiving applicants." : "Draft saved.");
      router.push(`/employer/jobs/${res.data!.jobId}?tab=${publish ? "form" : "overview"}`);
    });

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap items-center gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => go(i)}
              aria-current={step === i ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                step === i ? "border-primary bg-primary text-primary-foreground" : i < step ? "border-border bg-surface text-foreground" : "border-border bg-surface text-muted-foreground",
              )}
            >
              <span className={cn("grid size-5 place-items-center rounded-full text-xs", step === i ? "bg-white/20" : "bg-neutral-bg")}>
                {i < step ? <Check className="size-3" aria-hidden /> : i + 1}
              </span>
              {s}
            </button>
            {i < STEPS.length - 1 ? <span className="h-px w-6 bg-border" aria-hidden /> : null}
          </li>
        ))}
      </ol>

      {copiedFrom ? <p className="text-[13px] text-muted-foreground">Prefilled from “{copiedFrom}”. Nothing changes on the original job.</p> : null}

      {problems.length && step === 0 ? (
        <div role="alert" className="rounded-lg border border-danger-fg/30 bg-danger-bg p-3 text-sm text-danger-fg">
          <ul className="list-disc space-y-0.5 pl-4">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {step === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Job details</CardTitle>
            <CardDescription>What candidates will see on the application form and in their two-way fit summary.</CardDescription>
          </CardHeader>
          <CardContent>
            <JobDetailsForm value={details} onChange={setDetails} disabled={pending} />
          </CardContent>
        </Card>
      ) : null}

      {step === 1 ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-intelligence/30 bg-intelligence-soft p-4 text-[13px] text-intelligence-text">
            <p className="font-semibold">How matching uses these</p>
            <p className="mt-1">
              Essential requirements are checked first. Anyone with unknown information is asked a targeted question rather than rejected. Preferred criteria then rank applicants who meet the
              essentials. Only job-related criteria are allowed; protected characteristics are blocked.
            </p>
          </div>
          <RequirementsEditor value={reqs} onChange={setReqs} ctx={ctx} issues={issues} disabled={pending} />
        </div>
      ) : null}

      {step === 2 ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardHeader>
              <CardTitle>{details.title || "Untitled job"}</CardTitle>
              <CardDescription>
                {details.locationLabel} · {EMPLOYMENT_TYPE_LABELS[details.employmentType]} · {ARRANGEMENT_LABELS[details.arrangement]} · {details.currency} {String(details.salaryMin)}–
                {String(details.salaryMax)} per {details.period} · {String(details.positions)} position{Number(details.positions) === 1 ? "" : "s"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 text-sm">
              <p className="whitespace-pre-line text-muted-foreground">{details.description}</p>
              <RequirementSummary title="Essential requirements" items={essentials} empty="No essential requirements. Every applicant will be ranked on preferred criteria only." />
              <RequirementSummary title="Preferred criteria" items={preferred} empty="No preferred criteria. Applicants who meet the essentials won't be ranked further." />
            </CardContent>
          </Card>
          <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="size-4 text-primary" aria-hidden /> Application form
                </CardTitle>
                <CardDescription>A hosted form is generated from these requirements, asking only what&apos;s needed to evaluate them. You can edit the questions after saving.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {canPublish ? (
                  <Button className="w-full" onClick={() => submit(true)} disabled={pending}>
                    <Rocket /> {pending ? "Publishing…" : "Publish job"}
                  </Button>
                ) : (
                  <p className="text-[13px] text-muted-foreground">Your role can create drafts. An admin can publish this job.</p>
                )}
                <Button variant="secondary" className="w-full" onClick={() => submit(false)} disabled={pending}>
                  <Save /> Save as draft
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between border-t border-border pt-4">
        <Button variant="ghost" onClick={() => (step === 0 ? router.push("/employer/jobs") : go(step - 1))} disabled={pending}>
          <ArrowLeft /> {step === 0 ? "Cancel" : "Back"}
        </Button>
        {step < STEPS.length - 1 ? (
          <Button onClick={() => go(step + 1)} disabled={pending}>
            Continue <ArrowRight />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function RequirementSummary({ title, items, empty }: { title: string; items: Requirement[]; empty: string }) {
  const total = items.reduce((s, r) => s + r.weight, 0);
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {items.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {items.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span>{r.label}</span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge>{CRITERION_TYPE_LABELS[r.spec.type]}</Badge>
                {r.kind === "preferred" && total ? <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{Math.round((r.weight / total) * 100)}%</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}
