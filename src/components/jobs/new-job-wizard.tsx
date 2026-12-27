"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Eye, FileText, Rocket, Save } from "lucide-react";
import type { ApplicationQuestion, Job, Requirement } from "@/lib/domain/types";
import type { JobDetailsInput } from "@/lib/jobs/schema";
import { salaryFromDetails } from "@/lib/jobs/details";
import { applicationSetupProblems, setResumeRequired } from "@/lib/forms/application-setup";
import { buildDefaultQuestions } from "@/lib/forms/questions";
import { ApplicationSetupEditor } from "./application-setup-editor";
import { JOB_PRESETS } from "@/lib/jobs/presets";
import { locationHasPostcode } from "@/lib/geo/au-localities";
import { createJob } from "@/server/actions/jobs";
import { checkCriterionText } from "@/lib/fairness/guard";
import { PUBLISH_BLOCKED_HEADING, PUBLISH_BLOCKED_MESSAGE } from "@/lib/abn/legitimacy";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { JobDetailsForm } from "./job-details-form";
import { cleanDetails } from "./job-details-editor";
import { JobPublicSummary } from "./job-public-summary";
import { RequirementsEditor, type RequirementIssueLike } from "./requirements-editor";

/** Details (+ requirements) → application questions → candidate preview → post. */
const STEPS = ["Job details", "Application", "Preview"] as const;

function detailProblems(v: JobDetailsInput): string[] {
  const p: string[] = [];
  if (v.title.trim().length < 3) p.push("Enter a job title.");
  if (!v.industry?.trim()) p.push("Choose an industry.");
  if (!v.employmentTypes?.length) p.push("Select at least one employment type.");
  if (!v.city?.trim()) p.push("Choose a city.");
  if (!locationHasPostcode(v.locationLabel)) p.push("Enter a suburb or postcode, then pick a match from the list.");
  if (!v.arrangement) p.push("Choose a work arrangement.");
  if (v.description.trim().length < 20) p.push("Describe the role in at least 20 characters.");
  if (v.includeStartDate && !v.startDate) p.push("Choose a start date, or untick Include start date.");
  if (v.includeDeadline && !v.deadline) p.push("Choose an application deadline, or untick Include application deadline.");
  if (v.includePay) {
    const blank = (x: unknown) => x === "" || x === undefined || x === null;
    if (blank(v.salaryMin) && blank(v.salaryMax)) p.push("Enter the pay to advertise, or untick Include pay.");
    else if ([v.salaryMin, v.salaryMax].some((x) => !blank(x) && !(Number(x) >= 0))) p.push("Pay can't be negative.");
    else if (!blank(v.salaryMin) && !blank(v.salaryMax) && Number(v.salaryMax) < Number(v.salaryMin)) p.push("Maximum pay must be at least the minimum.");
  }
  if (v.includeHours) {
    const blank = (x: unknown) => x === "" || x === undefined || x === null;
    if (blank(v.hoursMin) || blank(v.hoursMax)) p.push("Enter min and max hours per week, or untick Include hours.");
    else if (!(Number(v.hoursMin) >= 0) || !(Number(v.hoursMax) >= 0)) p.push("Hours can't be negative.");
    else if (Number(v.hoursMax) < Number(v.hoursMin)) p.push("Maximum weekly hours must be at least the minimum.");
  }
  for (const issue of [v.title, v.description].flatMap(checkCriterionText)) p.push(issue.message);
  return p;
}

export function NewJobWizard({
  initialDetails,
  initialRequirements,
  initialQuestions,
  canPublish,
  publishBlocked = false,
  copiedFrom,
  orgName,
  draftId,
  presetKeys = [],
}: {
  initialDetails: JobDetailsInput;
  initialRequirements: Requirement[];
  initialQuestions?: ApplicationQuestion[];
  canPublish: boolean;
  /** The organisation's business details haven't been checked yet, so only drafts are allowed. */
  publishBlocked?: boolean;
  copiedFrom?: string;
  orgName: string;
  /** Continuing a saved draft: saving updates it instead of creating another job. */
  draftId?: string;
  /** Ready-made setups this organisation may start from. */
  presetKeys?: string[];
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState(initialDetails);
  const [reqs, setReqs] = useState(initialRequirements);
  const [questions, setQuestions] = useState<ApplicationQuestion[]>(() => {
    const seeded = initialQuestions?.length
      ? initialQuestions
      : buildDefaultQuestions({
          id: draftId ?? "new",
          requirements: initialRequirements,
          location: { lat: Number(initialDetails.lat) || 0, lng: Number(initialDetails.lng) || 0, label: initialDetails.locationLabel, city: initialDetails.city ?? "", country: initialDetails.country },
          salary: salaryFromDetails(initialDetails),
        });
    const resume = seeded.find((q) => q.type === "file");
    return setResumeRequired(seeded, resume?.required ?? true, draftId ?? "new");
  });
  const [issues, setIssues] = useState<RequirementIssueLike[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const [presetKey, setPresetKey] = useState("");
  const presets = JOB_PRESETS.filter((p) => presetKeys.includes(p.key));

  const applyPreset = (key: string) => {
    const preset = JOB_PRESETS.find((p) => p.key === key);
    if (!preset) return;
    const edited = details.title.trim() !== "" || reqs !== initialRequirements;
    if (edited && !window.confirm(`Replace this job's details and requirements with the "${preset.label}" setup?`)) return;
    setPresetKey(key);
    setDetails(preset.details(details));
    setReqs(preset.requirements());
    setQuestions(
      buildDefaultQuestions({
        id: draftId ?? "new",
        requirements: preset.requirements(),
        location: { lat: Number(details.lat) || 0, lng: Number(details.lng) || 0, label: details.locationLabel, city: details.city ?? "", country: details.country },
        salary: salaryFromDetails(preset.details(details)),
      }),
    );
    setIssues([]);
    setProblems([]);
    toast.success("Setup applied. Check the pay and dates, then preview.");
  };

  const pay = salaryFromDetails(details);
  const ctx = {
    currency: details.currency,
    period: details.period,
    country: details.country,
    location: { lat: Number(details.lat), lng: Number(details.lng), label: details.locationLabel },
    salaryMin: pay?.min,
    salaryMax: pay?.max,
  };
  const essentials = reqs.filter((r) => r.kind === "essential");
  const preferred = reqs.filter((r) => r.kind === "preferred");
  const incomplete = detailProblems(details).length > 0;

  const go = (to: number) => {
    if (to > 0) {
      const p = detailProblems(details);
      setProblems(p);
      if (p.length) {
        setStep(0);
        window.scrollTo({ top: 0 });
        return;
      }
    }
    if (to > 1) {
      const p = applicationSetupProblems(questions);
      setProblems(p);
      if (p.length) {
        setStep(1);
        window.scrollTo({ top: 0 });
        return;
      }
    }
    setProblems([]);
    setStep(to);
    window.scrollTo({ top: 0 });
  };

  const submit = (publish: boolean) =>
    start(async () => {
      const questionProblems = applicationSetupProblems(questions);
      if (questionProblems.length) {
        setProblems(questionProblems);
        setStep(1);
        toast.error(questionProblems[0]);
        return;
      }
      const res = await createJob(
        cleanDetails(details),
        reqs.map((r, i) => ({ ...r, order: i })),
        publish,
        draftId,
        questions,
      );
      if (!res.ok) {
        setIssues(res.issues ?? []);
        if (res.issues?.length) setStep(0);
        toast.error(res.error);
        return;
      }
      if (!publish) {
        toast.success("Draft saved. Find it under Drafts and continue whenever you're ready.");
        router.push("/employer/jobs?status=draft");
        return;
      }
      toast.success("Your job is live. Share the application link below.");
      router.push(`/employer/jobs/${res.data!.jobId}?published=1`);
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

      {problems.length && step < 2 ? (
        <div role="alert" className="rounded-lg border border-danger-fg/30 bg-danger-bg p-3 text-sm text-danger-fg">
          <p className="mb-1 font-medium">{step === 0 ? "Fill in the required details before reviewing:" : "Check the application questions:"}</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {step === 0 ? (
        <div className="space-y-4">
          {!draftId && presets.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Start from a ready-made setup</CardTitle>
                <CardDescription>Fills in the details, requirements and application questions for a role. Everything stays editable.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2 sm:grid-cols-2">
                  {presets.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      disabled={pending}
                      onClick={() => applyPreset(p.key)}
                      aria-pressed={presetKey === p.key}
                      className={cn(
                        "rounded-lg border p-3 text-left text-sm transition-colors hover:border-primary",
                        presetKey === p.key ? "border-primary bg-primary-soft" : "border-border bg-surface",
                      )}
                    >
                      <span className="block font-medium">{p.label}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{p.description}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Job details</CardTitle>
              <CardDescription>What candidates will see on the advertisement.</CardDescription>
            </CardHeader>
            <CardContent>
              <JobDetailsForm value={details} onChange={setDetails} disabled={pending} />
            </CardContent>
          </Card>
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

      {step === 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Application</CardTitle>
            <CardDescription>Choose what candidates must provide when they apply. Resume is mandatory unless you switch it off.</CardDescription>
          </CardHeader>
          <CardContent>
            <ApplicationSetupEditor questions={questions} onChange={setQuestions} country={details.country} jobKey={draftId ?? "new"} disabled={pending} />
          </CardContent>
        </Card>
      ) : null}

      {step === 2 ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Eye className="size-4 text-primary" aria-hidden /> Candidate preview
              </CardTitle>
              <CardDescription>This is exactly what candidates will see once you post the job. Go back to change any details.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-xl border border-border bg-background p-5 sm:p-6">
                <JobPublicSummary job={previewJob(details, reqs)} orgName={orgName} />
              </div>
              {!essentials.length || !preferred.length ? (
                <p className="mt-3 text-[13px] text-muted-foreground">
                  {!essentials.length ? "No essential requirements: every applicant will be ranked on preferred criteria only. " : ""}
                  {!preferred.length ? "No preferred criteria: applicants who meet the essentials won't be ranked further." : ""}
                </p>
              ) : null}
            </CardContent>
          </Card>
          <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="size-4 text-primary" aria-hidden /> Post job
                </CardTitle>
                <CardDescription>
                  Posting makes this advertisement public on its application link and lists it in Jobs for candidates. Applicants answer the questions you set on the Application step.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {canPublish && publishBlocked ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-[13px] dark:border-amber-900/50 dark:bg-amber-950/30" data-testid="publish-blocked">
                    <p className="font-semibold text-[#172b4d] dark:text-foreground">{PUBLISH_BLOCKED_HEADING}</p>
                    <p className="mt-1 text-muted-foreground">{PUBLISH_BLOCKED_MESSAGE}</p>
                    <a href="/employer/verification" className="mt-2 inline-block font-medium text-[#0052cc] hover:underline dark:text-primary">
                      Verify your business
                    </a>
                  </div>
                ) : canPublish ? (
                  <Button className="w-full" onClick={() => submit(true)} disabled={pending}>
                    <Rocket /> {pending ? "Posting…" : "Post job"}
                  </Button>
                ) : (
                  <p className="text-[13px] text-muted-foreground">Your role can create drafts. An admin can post this job.</p>
                )}
                <Button variant="secondary" className="w-full" onClick={() => submit(false)} disabled={pending}>
                  <Save /> {pending ? "Saving…" : "Save as draft"}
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
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => submit(false)} disabled={pending}>
            <Save /> {pending ? "Saving…" : "Save as draft"}
          </Button>
          {step === 0 ? (
            <Button
              variant={incomplete ? "secondary" : "primary"}
              className={cn(incomplete && "opacity-60")}
              onClick={() => go(1)}
              disabled={pending}
              aria-disabled={incomplete ? true : undefined}
            >
              Application <ArrowRight />
            </Button>
          ) : null}
          {step === 1 ? (
            <Button onClick={() => go(2)} disabled={pending}>
              Review job <ArrowRight />
            </Button>
          ) : null}
        </div>
      </div>
      <p className="-mt-3 text-right text-xs text-muted-foreground">
        {publishBlocked
          ? "Save this as a draft now. Business verification is required before it can be posted as an active job. Drafts stay private."
          : "Not finished? Save a draft and pick it up later from Jobs → Drafts. Drafts stay private."}
      </p>
    </div>
  );
}

function previewJob(d: JobDetailsInput, requirements: Requirement[]): Job {
  return {
    id: "preview",
    orgId: "",
    slug: "preview",
    title: d.title.trim() || "Untitled job",
    department: d.department ?? "",
    industry: d.industry,
    employmentTypes: d.employmentTypes?.length ? d.employmentTypes : [],
    positions: Number(d.positions) || 1,
    description: d.description,
    responsibilities: cleanDetails(d).responsibilities ?? [],
    location: { lat: Number(d.lat), lng: Number(d.lng), label: d.locationLabel, city: d.city ?? "", country: d.country },
    arrangement: d.arrangement,
    salary: salaryFromDetails(d),
    weeklyHours:
      d.includeHours && d.hoursMin !== "" && d.hoursMax !== "" && d.hoursMin != null && d.hoursMax != null
        ? { min: Number(d.hoursMin), max: Number(d.hoursMax) }
        : undefined,
    startDate: d.startDate || undefined,
    deadline: d.deadline || undefined,
    status: "open",
    requirements,
    requirementsVersion: 1,
    questions: [],
    marketplaceVisible: true,
    createdAt: "",
    updatedAt: "",
  };
}
