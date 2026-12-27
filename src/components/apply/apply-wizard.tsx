"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import type { AnswerValue, ApplicationQuestion, Job } from "@/lib/domain/types";
import { validateAnswers, visibleQuestions } from "@/lib/forms/questions";
import { applyWithProfile } from "@/server/actions/apply";
import { JobPublicSummary } from "@/components/jobs/job-public-summary";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { QuestionFields, type ProfileResumeChoice } from "./question-fields";

const MAX_RESUME_BYTES = 4 * 1024 * 1024;

function blankAnswer(value: AnswerValue | undefined) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

export function ApplyWizard({
  open,
  onOpenChange,
  job,
  orgName,
  questions,
  initialAnswers = {},
  savedResume = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  job: Job;
  orgName: string;
  questions: ApplicationQuestion[];
  initialAnswers?: Record<string, AnswerValue>;
  savedResume?: { fileName: string } | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"description" | "application" | "done">("description");
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(() => {
    const next = { ...initialAnswers };
    // Availability is set in this application, using the same weekly editor as the Availability page.
    for (const q of questions) if (q.type === "availability_grid") delete next[q.id];
    return next;
  });
  const [file, setFile] = useState<File | null>(null);
  const [resumeChoice, setResumeChoice] = useState<ProfileResumeChoice>(savedResume?.fileName ? "saved" : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const resume = questions.find((q) => q.type === "file");
  const hasResume = resumeChoice === "saved" ? !!savedResume?.fileName : resumeChoice === "upload" && !!file;
  const gaps = useMemo(() => {
    const validated = validateAnswers(questions, answers);
    const next = validated.ok ? {} : { ...validated.errors };
    if (resume?.required && !hasResume) next[resume.id] = "Please attach your resume.";
    return next;
  }, [answers, hasResume, questions, resume]);
  const ready = Object.keys(gaps).length === 0;

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setStep("description");
      setErrors({});
      setFormError(null);
    }
  };

  const submit = () => {
    if (!ready) {
      setErrors(gaps);
      setFormError("Answer the mandatory questions before you submit.");
      return;
    }
    const fd = new FormData();
    fd.set("slug", job.slug);
    fd.set("jobId", job.id);
    fd.set("answers", JSON.stringify(answers));
    fd.set("resumeChoice", resumeChoice);
    if (resumeChoice === "upload" && file) fd.set("file", file);
    start(async () => {
      const res = await applyWithProfile(fd);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setErrors({});
      setFormError(null);
      setStep("done");
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        className="max-w-2xl"
        title={step === "done" ? "Application submitted" : step === "description" ? "Job description" : "Your application"}
        description={step === "description" ? "Read the role, then continue to the application." : step === "application" ? "Complete what this employer asked for." : undefined}
      >
        {step === "done" ? (
          <div className="space-y-4" role="status">
            <p className="flex items-center gap-2 font-semibold text-positive-fg">
              <CheckCircle2 className="size-5" aria-hidden /> {orgName} has received your application.
            </p>
            <Button type="button" onClick={() => close(false)}>
              Close
            </Button>
          </div>
        ) : null}

        {step === "description" ? (
          <div className="space-y-4">
            <JobPublicSummary job={job} orgName={orgName} />
            <div className="flex justify-end">
              <Button type="button" onClick={() => setStep("application")}>
                Continue
              </Button>
            </div>
          </div>
        ) : null}

        {step === "application" ? (
          <div className="space-y-4">
            {formError ? (
              <div role="alert" className="rounded-lg border border-danger-fg/30 bg-danger-bg p-3 text-sm text-danger-fg">
                {formError}
              </div>
            ) : null}
            <QuestionFields
              questions={questions}
              answers={answers}
              onChange={setAnswers}
              errors={errors}
              disabled={pending}
              fileName={file?.name}
              onFile={(next) => {
                if (next && next.size > MAX_RESUME_BYTES) {
                  if (resume) setErrors((prev) => ({ ...prev, [resume.id]: "This file is over 4 MB. Please choose a smaller PDF or DOCX." }));
                  setFile(null);
                  return;
                }
                setFile(next);
                setResumeChoice(next ? "upload" : savedResume?.fileName ? "saved" : "");
              }}
              savedResume={savedResume}
              resumeChoice={resumeChoice}
              onResumeChoice={(choice) => {
                setResumeChoice(choice);
                if (choice !== "upload") setFile(null);
              }}
              fromProfile={Object.keys(initialAnswers).filter((id) => !blankAnswer(initialAnswers[id]) && questions.find((q) => q.id === id)?.type !== "availability_grid")}
            />
            {!ready ? (
              <p className="text-xs text-muted-foreground">
                {visibleQuestions(questions, answers).filter((q) => q.required).length
                  ? "Mandatory items are marked with *. Submit stays unavailable until those are filled in."
                  : null}
              </p>
            ) : null}
            <div className="flex justify-between gap-2">
              <Button type="button" variant="ghost" onClick={() => setStep("description")} disabled={pending}>
                Back
              </Button>
              <Button type="button" onClick={submit} disabled={pending || !ready}>
                {pending ? "Submitting…" : "Submit application"}
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function ApplyNowButton({
  job,
  orgName,
  questions,
  initialAnswers,
  savedResume,
  className,
}: {
  job: Job;
  orgName: string;
  questions: ApplicationQuestion[];
  initialAnswers?: Record<string, AnswerValue>;
  savedResume?: { fileName: string } | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" className={className} onClick={() => setOpen(true)}>
        Apply now
      </Button>
      <ApplyWizard open={open} onOpenChange={setOpen} job={job} orgName={orgName} questions={questions} initialAnswers={initialAnswers} savedResume={savedResume} />
    </>
  );
}
