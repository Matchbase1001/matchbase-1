"use client";

import { useRef, type ReactNode } from "react";
import { Upload } from "lucide-react";
import type { AnswerValue, ApplicationQuestion, WeeklyAvailability } from "@/lib/domain/types";
import { emptyAvailability, inputToMinutes } from "@/lib/domain/time";
import { isCoverLetterFileQuestion, isResumeFileQuestion, visibleQuestions } from "@/lib/forms/questions";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { AvailabilityEditor } from "@/components/candidate/availability-editor";
import { cn } from "@/lib/utils";

/** Which resume a signed-in candidate is attaching. Empty means none chosen yet. */
export type ProfileResumeChoice = "" | "saved" | "upload";

/** Renders a job's application questions with conditional logic applied live. */
export function QuestionFields({
  questions,
  answers,
  onChange,
  errors = {},
  disabled,
  fileName,
  onFile,
  coverLetterFileName,
  onCoverLetterFile,
  savedResume,
  resumeChoice,
  onResumeChoice,
  fromProfile = [],
}: {
  questions: ApplicationQuestion[];
  answers: Record<string, AnswerValue>;
  onChange: (next: Record<string, AnswerValue>) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
  fileName?: string;
  onFile?: (file: File | null) => void;
  coverLetterFileName?: string;
  onCoverLetterFile?: (file: File | null) => void;
  /** Resume already stored on the signed-in candidate's profile. Null when they have none. Omit on the public form. */
  savedResume?: { fileName: string } | null;
  resumeChoice?: ProfileResumeChoice;
  onResumeChoice?: (choice: ProfileResumeChoice) => void;
  /** Question ids filled from the saved profile. The candidate can still change them. */
  fromProfile?: string[];
}) {
  const set = (id: string, v: AnswerValue) => onChange({ ...answers, [id]: v });
  const visible = visibleQuestions(questions, answers);

  return (
    <div className="space-y-6">
      {visible.map((q) => {
        const id = `q-${q.id}`;
        const error = errors[q.id];
        const v = answers[q.id];
        const profileNote = fromProfile.includes(q.id) ? <ProfileNote /> : null;
        switch (q.type) {
          case "yes_no":
            return (
              <fieldset key={q.id} className="space-y-2" aria-describedby={q.help ? `${id}-help` : undefined}>
                <legend className="text-sm font-medium">
                  {q.label}
                  {q.required ? <Required /> : null}
                </legend>
                {q.help ? (
                  <p id={`${id}-help`} className="text-xs text-muted-foreground">
                    {q.help}
                  </p>
                ) : null}
                {profileNote}
                <div className="flex gap-2">
                  {[true, false].map((opt) => (
                    <label
                      key={String(opt)}
                      className={cn(
                        "flex h-9 cursor-pointer items-center gap-2 rounded-md border px-4 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary",
                        v === opt ? "border-primary bg-primary-soft font-medium text-primary" : "border-border hover:border-border-strong",
                      )}
                    >
                      <input type="radio" className="sr-only" name={id} checked={v === opt} disabled={disabled} onChange={() => set(q.id, opt)} />
                      {opt ? "Yes" : "No"}
                    </label>
                  ))}
                </div>
                <ErrorText error={error} />
              </fieldset>
            );
          case "single_choice":
          case "multi_choice": {
            const multi = q.type === "multi_choice";
            const selected = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
            return (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-sm font-medium">
                  {q.label}
                  {q.required ? <Required /> : null}
                </legend>
                {q.help ? <p className="text-xs text-muted-foreground">{q.help}</p> : null}
                {profileNote}
                <div className="grid gap-2 sm:grid-cols-2">
                  {(q.options ?? []).map((o) => (
                    <label key={o} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:border-border-strong">
                      {multi ? (
                        <Checkbox checked={selected.includes(o)} disabled={disabled} onCheckedChange={(c) => set(q.id, c ? [...selected, o] : selected.filter((x) => x !== o))} />
                      ) : (
                        <input type="radio" name={id} checked={v === o} disabled={disabled} onChange={() => set(q.id, o)} className="size-4 accent-primary" />
                      )}
                      {o}
                    </label>
                  ))}
                </div>
                <ErrorText error={error} />
              </fieldset>
            );
          }
          case "availability_grid":
            return (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-sm font-medium">
                  {q.label}
                  {q.required ? <Required /> : null}
                </legend>
                {q.help ? <p className="text-xs text-muted-foreground">{q.help}</p> : null}
                {profileNote}
                <AvailabilityEditor
                  idPrefix={id}
                  value={(v as WeeklyAvailability | undefined) ?? emptyAvailability(Intl.DateTimeFormat().resolvedOptions().timeZone)}
                  onChange={(av) => set(q.id, av)}
                  disabled={disabled}
                />
                <ErrorText error={error} />
              </fieldset>
            );
          case "time_range": {
            const [s = "", e = ""] = typeof v === "string" ? v.split("-") : [];
            const update = (start: string, end: string) => set(q.id, start ? `${start}-${end}` : "");
            const bad = s && e && (inputToMinutes(e) ?? 0) <= (inputToMinutes(s) ?? 0);
            return (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-sm font-medium">
                  {q.label}
                  {q.required ? <Required /> : null}
                </legend>
                {q.help ? <p className="text-xs text-muted-foreground">{q.help}</p> : null}
                {profileNote}
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`${id}-s`} className="text-[13px] text-muted-foreground">
                    From
                  </label>
                  <Input id={`${id}-s`} type="time" className="w-36" value={s} disabled={disabled} onChange={(ev) => update(ev.target.value, e)} />
                  <label htmlFor={`${id}-e`} className="text-[13px] text-muted-foreground">
                    until
                  </label>
                  <Input id={`${id}-e`} type="time" className="w-36" value={e} disabled={disabled} onChange={(ev) => update(s, ev.target.value)} aria-invalid={!!bad} />
                  {s && !e ? <span className="text-xs text-muted-foreground">No finish time — that&apos;s fine if you&apos;re not sure.</span> : null}
                </div>
                <ErrorText error={bad ? "The finish time must be after the start time." : error} />
              </fieldset>
            );
          }
          case "file":
            if (isCoverLetterFileQuestion(q)) {
              if (!onCoverLetterFile) return null;
              return (
                <Field key={q.id} label={q.label} htmlFor={id} required={q.required} error={error} hint={<>PDF or DOCX, up to 4 MB. Stored privately and only shared with this employer. {profileNote}</>}>
                  <Input
                    id={id}
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="h-auto py-1.5"
                    disabled={disabled}
                    onChange={(e) => onCoverLetterFile(e.target.files?.[0] ?? null)}
                  />
                  {coverLetterFileName ? <span className="text-xs text-muted-foreground">Selected: {coverLetterFileName}</span> : null}
                </Field>
              );
            }
            if (!onFile) return null;
            if (onResumeChoice && isResumeFileQuestion(q)) {
              return (
                <Field
                  key={q.id}
                  label={q.label}
                  htmlFor={id}
                  required={q.required}
                  error={error}
                  hint={
                    <>
                      PDF or DOCX, up to 4 MB. Stored privately and only shared with this employer. {resumeChoice === "saved" ? <ProfileNote /> : profileNote}
                    </>
                  }
                >
                  <ResumeSourcePicker
                    id={id}
                    savedFileName={savedResume?.fileName ?? null}
                    uploadedName={fileName}
                    choice={resumeChoice ?? ""}
                    disabled={disabled}
                    invalid={!!error}
                    onChoice={onResumeChoice}
                    onFile={onFile}
                  />
                </Field>
              );
            }
            return (
              <Field key={q.id} label={q.label} htmlFor={id} required={q.required} error={error} hint={<>PDF or DOCX, up to 4 MB. Stored privately and only shared with this employer. {profileNote}</>}>
                <Input
                  id={id}
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="h-auto py-1.5"
                  disabled={disabled}
                  onChange={(e) => onFile(e.target.files?.[0] ?? null)}
                />
                {fileName ? <span className="text-xs text-muted-foreground">Selected: {fileName}</span> : null}
              </Field>
            );
          case "long_text":
            return (
              <Field key={q.id} label={q.label} htmlFor={id} required={q.required} error={error} hint={fieldHint(q.help, profileNote)}>
                <Textarea id={id} rows={q.id.endsWith("-cover-letter") || /^cover letter$/i.test(q.label) ? 10 : 4} maxLength={q.id.endsWith("-cover-letter") || /^cover letter$/i.test(q.label) ? 8000 : 4000} value={typeof v === "string" ? v : ""} disabled={disabled} onChange={(e) => set(q.id, e.target.value)} />
              </Field>
            );
          default:
            return (
              <Field key={q.id} label={q.label} htmlFor={id} required={q.required} error={error} hint={fieldHint(q.help, profileNote)}>
                <Input
                  id={id}
                  type={q.type === "number" ? "number" : q.type === "date" ? "date" : "text"}
                  min={q.type === "number" ? 0 : undefined}
                  step={q.type === "number" ? "any" : undefined}
                  inputMode={q.type === "number" ? "decimal" : undefined}
                  maxLength={q.type === "short_text" ? 300 : undefined}
                  value={v === undefined || v === null ? "" : String(v)}
                  disabled={disabled}
                  onChange={(e) => set(q.id, q.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)}
                  className={q.type === "number" || q.type === "date" ? "max-w-48" : undefined}
                />
              </Field>
            );
        }
      })}
    </div>
  );
}

const RESUME_ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Saved-profile resume dropdown beside the upload control. A new file becomes the selected choice. */
function ResumeSourcePicker({
  id,
  savedFileName,
  uploadedName,
  choice,
  disabled,
  invalid,
  onChoice,
  onFile,
}: {
  id: string;
  savedFileName: string | null;
  uploadedName?: string;
  choice: ProfileResumeChoice;
  disabled?: boolean;
  invalid?: boolean;
  onChoice: (choice: ProfileResumeChoice) => void;
  onFile: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const choose = (next: ProfileResumeChoice) => {
    if (next !== "upload" && inputRef.current) inputRef.current.value = "";
    onChoice(next);
  };
  return (
    <div className="flex items-center gap-2">
      <Select
        id={id}
        value={choice}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        wrapperClassName="min-w-0 flex-1"
        onChange={(e) => {
          const next = e.target.value;
          if (next === "saved" || next === "upload" || next === "") choose(next);
        }}
      >
        {savedFileName ? <option value="saved">{savedFileName}</option> : <option value="">No resume saved yet</option>}
        {uploadedName ? <option value="upload">{uploadedName}</option> : null}
      </Select>
      <Button type="button" variant="secondary" className="shrink-0" disabled={disabled} onClick={() => inputRef.current?.click()}>
        <Upload /> Upload
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={RESUME_ACCEPT}
        className="sr-only"
        aria-label="Upload a resume"
        disabled={disabled}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
    </div>
  );
}

function ProfileNote() {
  return <span className="block text-xs text-muted-foreground">From your profile. Change it if this job is different.</span>;
}

function fieldHint(help: string | undefined, profileNote: ReactNode) {
  if (!help && !profileNote) return undefined;
  return (
    <>
      {help ? <span>{help}</span> : null}
      {profileNote}
    </>
  );
}

function Required() {
  return (
    <>
      <span className="ml-0.5 text-danger-fg" aria-hidden>
        *
      </span>
      <span className="sr-only"> (required)</span>
    </>
  );
}

function ErrorText({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="text-xs text-danger-fg">
      {error}
    </p>
  ) : null;
}
