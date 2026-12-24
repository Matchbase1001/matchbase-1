"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, Send } from "lucide-react";
import type { AnswerValue, ApplicationQuestion } from "@/lib/domain/types";
import { submitHostedApplication, applyWithProfile } from "@/server/actions/apply";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { CopyButton } from "@/components/ui/copy-button";
import { brand } from "@/config/brand";
import { QuestionFields, type ProfileResumeChoice } from "./question-fields";
import { HumanCheck } from "./human-check";

/** Must stay under the host's 4.5 MB request limit, with room for the rest of the form. */
const MAX_RESUME_BYTES = 4 * 1024 * 1024;

type Done = { statusUrl?: string; questionsAsked: number; bookingPath?: string };

function blankAnswer(value: AnswerValue | undefined) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

export function HostedApplyForm({
  slug,
  jobId,
  questions,
  source,
  orgName,
  siteUrl,
  mode = "public",
  initialAnswers = {},
  savedResume = null,
  journey,
  onSuccess,
}: {
  slug: string;
  jobId: string;
  questions: ApplicationQuestion[];
  source?: string;
  orgName: string;
  siteUrl: string;
  mode?: "public" | "profile";
  initialAnswers?: Record<string, AnswerValue>;
  /** Resume stored on the signed-in candidate's profile. Used only in profile mode. */
  savedResume?: { fileName: string } | null;
  /** Private beta confirmation. Shown only after the application is saved. */
  journey?: { jobTitle: string };
  onSuccess?: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(initialAnswers);
  const [contact, setContact] = useState({ fullName: "", email: "", phone: "" });
  const [consent, setConsent] = useState(false);
  const [followUps, setFollowUps] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [resumeChoice, setResumeChoice] = useState<ProfileResumeChoice>(mode === "profile" && savedResume?.fileName ? "saved" : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [pending, start] = useTransition();
  // Bot checks for the public form: when the form was opened, a field people
  // never see, and the optional "verify you're human" token.
  const [openedAt] = useState(() => Date.now());
  const [trap, setTrap] = useState("");
  const [humanToken, setHumanToken] = useState("");
  const [humanReset, setHumanReset] = useState(0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.set("slug", slug);
    fd.set("jobId", jobId);
    fd.set("answers", JSON.stringify(answers));
    if (source) fd.set("source", source);
    if (mode === "profile") {
      fd.set("resumeChoice", resumeChoice);
      if (resumeChoice === "upload" && file) fd.set("file", file);
    } else if (file) {
      fd.set("file", file);
    }
    if (mode === "public") {
      fd.set("fullName", contact.fullName);
      fd.set("email", contact.email);
      fd.set("phone", contact.phone);
      if (consent) fd.set("consent", "on");
      if (followUps) fd.set("followUps", "on");
      fd.set("startedAt", String(openedAt));
      fd.set("company_website", trap);
      fd.set("humanToken", humanToken);
    }
    start(async () => {
      const res = mode === "public" ? await submitHostedApplication(fd) : await applyWithProfile(fd);
      if (!res.ok) {
        if (mode === "public") setHumanReset((n) => n + 1);
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        requestAnimationFrame(() => document.querySelector<HTMLElement>("[role=alert]")?.scrollIntoView({ block: "center", behavior: "smooth" }));
        return;
      }
      setErrors({});
      setFormError(null);
      onSuccess?.();
      setDone({ statusUrl: res.data?.statusUrl, questionsAsked: res.data?.questionsAsked ?? 0, bookingPath: res.data?.bookingPath });
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  if (done && journey) {
    return (
      <div className="space-y-4 rounded-xl border border-positive-fg/30 bg-positive-bg/50 p-6" role="status">
        <p className="flex items-center gap-2 text-lg font-semibold text-positive-fg">
          <CheckCircle2 className="size-5" aria-hidden /> Congratulations! Your application has been successfully submitted.
        </p>
        <p className="text-sm">
          Your application for {journey.jobTitle} at {orgName} has been received. You can now complete your Matchbase profile and availability to help employers understand more about you.
        </p>
        <p className="text-sm text-muted-foreground">You can finish these later. Your application is already submitted.</p>
        <div className="flex flex-wrap gap-2">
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

  if (done) {
    return (
      <div className="space-y-4 rounded-xl border border-positive-fg/30 bg-positive-bg/50 p-6" role="status">
        <p className="flex items-center gap-2 text-lg font-semibold text-positive-fg">
          <CheckCircle2 className="size-5" aria-hidden /> Application submitted
        </p>
        <p className="text-sm">
          {orgName} has received your application. A person at {orgName} reviews applications; nothing is decided automatically.
          {done.questionsAsked ? ` They have ${done.questionsAsked === 1 ? "one quick question" : `${done.questionsAsked} quick questions`} to complete your application.` : ""}
        </p>
        {done.bookingPath ? (
          <div className="space-y-2 rounded-lg border border-primary/30 bg-primary-soft p-4">
            <p className="font-semibold">You&apos;re shortlisted for an interview</p>
            <p className="text-sm">You meet everything {orgName} is looking for. Pick an interview time now while places are free.</p>
            <Button asChild>
              <Link href={done.bookingPath}>Book my interview</Link>
            </Button>
          </div>
        ) : null}
        {done.statusUrl ? (
          <div className="space-y-2 rounded-lg border border-border bg-surface p-4">
            <p className="text-sm font-medium">Your private status link</p>
            <p className="text-[13px] text-muted-foreground">
              Use it to check your status and answer any follow-up questions. Email delivery isn&apos;t configured in this environment, so please save this link now.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-surface-subtle px-2 py-1.5 text-xs">{`${siteUrl}${done.statusUrl}`}</code>
              <CopyButton value={`${siteUrl}${done.statusUrl}`} label="Copy link" />
              <Button asChild size="sm">
                <Link href={done.statusUrl}>{done.questionsAsked ? "Answer now" : "View status"}</Link>
              </Button>
            </div>
          </div>
        ) : (
          <Button asChild>
            <Link href={done.questionsAsked ? "/candidate/messages" : "/candidate/applications"}>{done.questionsAsked ? "Answer the questions" : "View my applications"}</Link>
          </Button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-8">
      {formError ? (
        <div role="alert" className="rounded-lg border border-danger-fg/30 bg-danger-bg p-3 text-sm text-danger-fg">
          {formError}
        </div>
      ) : null}
      {mode === "public" ? (
        <section className="space-y-4">
          <h2 className="text-base font-semibold">Your details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="fullName" required error={errors.fullName} className="sm:col-span-2">
              <Input id="fullName" autoComplete="name" value={contact.fullName} onChange={(e) => setContact({ ...contact, fullName: e.target.value })} aria-invalid={!!errors.fullName} />
            </Field>
            <Field label="Email" htmlFor="email" required error={errors.email}>
              <Input id="email" type="email" autoComplete="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} aria-invalid={!!errors.email} />
            </Field>
            <Field label="Phone" htmlFor="phone" hint="Optional">
              <Input id="phone" type="tel" autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
            </Field>
          </div>
        </section>
      ) : null}
      <section className="space-y-4">
        <h2 className="text-base font-semibold">About the role</h2>
        <QuestionFields
          questions={questions}
          answers={answers}
          onChange={setAnswers}
          errors={errors}
          disabled={pending}
          fileName={file?.name}
          onFile={(next) => {
            const fileQuestion = questions.find((q) => q.type === "file");
            if (next && next.size > MAX_RESUME_BYTES) {
              // Checked here: a bigger file is refused by the host before the server sees it.
              if (fileQuestion) setErrors((prev) => ({ ...prev, [fileQuestion.id]: "This file is over 4 MB. Please choose a smaller PDF or DOCX." }));
              setFile(null);
              return;
            }
            if (fileQuestion) setErrors(({ [fileQuestion.id]: _cleared, ...rest }) => rest);
            setFile(next);
            if (mode !== "profile") return;
            setResumeChoice(next ? "upload" : savedResume?.fileName ? "saved" : "");
          }}
          savedResume={mode === "profile" ? savedResume : undefined}
          resumeChoice={resumeChoice}
          onResumeChoice={
            mode === "profile"
              ? (choice) => {
                  setResumeChoice(choice);
                  if (choice !== "upload") setFile(null);
                }
              : undefined
          }
          fromProfile={mode === "profile" ? Object.keys(initialAnswers).filter((id) => !blankAnswer(initialAnswers[id])) : []}
        />
      </section>
      {mode === "public" ? (
        <section className="space-y-3 rounded-lg border border-border bg-surface-subtle p-4 text-sm">
          <label className="flex items-start gap-2.5">
            <Checkbox className="mt-0.5" checked={consent} onCheckedChange={(v) => setConsent(v === true)} aria-invalid={!!errors.consent} />
            <span>
              I agree that {orgName} may process my application for this role. My details are shared only with {orgName} and won&apos;t be added to any talent marketplace.{" "}
              <Link href="/privacy" className="text-primary underline-offset-2 hover:underline">
                Privacy notice
              </Link>
            </span>
          </label>
          {errors.consent ? (
            <p role="alert" className="text-xs text-danger-fg">
              {errors.consent}
            </p>
          ) : null}
          <label className="flex items-start gap-2.5">
            <Checkbox className="mt-0.5" checked={followUps} onCheckedChange={(v) => setFollowUps(v === true)} />
            <span>{orgName} may ask me short follow-up questions about this application instead of guessing missing details.</span>
          </label>
          {/* Left empty by people: it is off screen and skipped by keyboards and screen readers. */}
          <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
            <label>
              Company website
              <input type="text" name="company_website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
            </label>
          </div>
          <HumanCheck onToken={setHumanToken} resetSignal={humanReset} />
        </section>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Your {brand.name} profile (experience, skills, qualifications, availability and contact details) will be shared with {orgName} for this application only.
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto">
        <Send /> {pending ? "Submitting…" : "Submit application"}
      </Button>
    </form>
  );
}
