"use client";

import type { ReactNode } from "react";
import type { AnswerValue, ApplicationQuestion, WeeklyAvailability } from "@/lib/domain/types";
import { emptyAvailability, inputToMinutes } from "@/lib/domain/time";
import { visibleQuestions } from "@/lib/forms/questions";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { AvailabilityEditor } from "@/components/candidate/availability-editor";
import { cn } from "@/lib/utils";

/** Renders a job's application questions with conditional logic applied live. */
export function QuestionFields({
  questions,
  answers,
  onChange,
  errors = {},
  disabled,
  fileName,
  onFile,
  fromProfile = [],
}: {
  questions: ApplicationQuestion[];
  answers: Record<string, AnswerValue>;
  onChange: (next: Record<string, AnswerValue>) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
  fileName?: string;
  onFile?: (file: File | null) => void;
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
            if (!onFile) return null;
            return (
              <Field key={q.id} label={q.label} htmlFor={id} required={q.required} error={error} hint={<>PDF or DOCX, up to 5 MB. Stored privately and only shared with this employer. {profileNote}</>}>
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
                <Textarea id={id} rows={4} maxLength={4000} value={typeof v === "string" ? v : ""} disabled={disabled} onChange={(e) => set(q.id, e.target.value)} />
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
