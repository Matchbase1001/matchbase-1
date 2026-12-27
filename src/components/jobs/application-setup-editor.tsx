"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ApplicationQuestion, QuestionType } from "@/lib/domain/types";
import {
  CUSTOM_ANSWER_TYPES,
  addCustomQuestion,
  availabilityQuestion,
  customQuestions,
  followUpFor,
  removeQuestion,
  resumeQuestion,
  setAvailability,
  setResumeRequired,
  setWorkRights,
  setYesDescription,
  updateCustomQuestion,
  workRightsQuestion,
} from "@/lib/forms/application-setup";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Switch } from "@/components/ui/primitives";

export function ApplicationSetupEditor({
  questions,
  onChange,
  country,
  jobKey,
  disabled,
}: {
  questions: ApplicationQuestion[];
  onChange: (next: ApplicationQuestion[]) => void;
  country: string;
  jobKey: string;
  disabled?: boolean;
}) {
  const workRights = workRightsQuestion(questions);
  const availability = availabilityQuestion(questions);
  const resume = resumeQuestion(questions);
  const customs = customQuestions(questions);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<QuestionType>("yes_no");
  const [required, setRequired] = useState(true);
  const [askDescriptionIfYes, setAskDescriptionIfYes] = useState(true);
  const [options, setOptions] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const resetDraft = () => {
    setLabel("");
    setType("yes_no");
    setRequired(true);
    setAskDescriptionIfYes(true);
    setOptions("");
    setProblem(null);
  };

  const create = () => {
    const trimmed = label.trim();
    if (trimmed.length < 2) {
      setProblem("Write the question first.");
      return;
    }
    const parsedOptions = options
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if ((type === "single_choice" || type === "multi_choice") && parsedOptions.length < 2) {
      setProblem("Add at least two options, separated by commas.");
      return;
    }
    onChange(addCustomQuestion(questions, { label: trimmed, type, required, options: parsedOptions, askDescriptionIfYes }, jobKey));
    resetDraft();
    setCreating(false);
  };

  return (
    <div className="space-y-4">
      <StandardRow
        title={`Right to work in ${country}`}
        description="Ask whether the candidate can legally work here."
        included={!!workRights}
        required={workRights?.required ?? true}
        disabled={disabled}
        onInclude={(include) => onChange(setWorkRights(questions, include, workRights?.required ?? true, country, jobKey))}
        onRequired={(next) => onChange(setWorkRights(questions, true, next, country, jobKey))}
      />
      <StandardRow
        title="Availability"
        description="Candidates set their weekly schedule during the application."
        included={!!availability}
        required={availability?.required ?? true}
        disabled={disabled}
        onInclude={(include) => onChange(setAvailability(questions, include, availability?.required ?? true, jobKey))}
        onRequired={(next) => onChange(setAvailability(questions, true, next, jobKey))}
      />
      <StandardRow
        title="Resume upload"
        description="On by default. Switch mandatory off if a resume is optional for this job."
        included
        required={resume?.required ?? true}
        disabled={disabled}
        lockInclude
        onInclude={() => undefined}
        onRequired={(next) => onChange(setResumeRequired(questions, next, jobKey))}
      />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold">Your questions</p>
            <p className="text-xs text-muted-foreground">Add anything specific to this role. Mandatory questions must be answered before the application can be submitted.</p>
          </div>
          <Button type="button" variant="secondary" disabled={disabled} onClick={() => setCreating(true)}>
            <Plus /> Create questions
          </Button>
        </div>

        {creating ? (
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <Field label="Question" htmlFor="custom-question">
              <Textarea id="custom-question" rows={2} value={label} disabled={disabled} onChange={(e) => setLabel(e.target.value)} placeholder="Do you have similar experience to this role?" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Answer type" htmlFor="custom-type">
                <Select id="custom-type" value={type} disabled={disabled} onChange={(e) => setType(e.target.value as QuestionType)}>
                  {CUSTOM_ANSWER_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <Switch checked={required} disabled={disabled} onCheckedChange={setRequired} /> Mandatory
              </label>
            </div>
            {type === "yes_no" ? (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={askDescriptionIfYes} disabled={disabled} onCheckedChange={setAskDescriptionIfYes} /> If they answer yes, ask for a description
              </label>
            ) : null}
            {type === "single_choice" || type === "multi_choice" ? (
              <Field label="Options" htmlFor="custom-options" hint="Separate with commas">
                <Input id="custom-options" value={options} disabled={disabled} onChange={(e) => setOptions(e.target.value)} />
              </Field>
            ) : null}
            {problem ? (
              <p role="alert" className="text-xs text-danger-fg">
                {problem}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button type="button" disabled={disabled} onClick={create}>
                Add question
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  resetDraft();
                  setCreating(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {customs.length ? (
          <ul className="space-y-2">
            {customs.map((q) => {
              const followUp = followUpFor(questions, q.id);
              return (
                <li key={q.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1 space-y-2">
                      <Field label="Question" htmlFor={`${q.id}-label`}>
                        <Input id={`${q.id}-label`} value={q.label} disabled={disabled} onChange={(e) => onChange(updateCustomQuestion(questions, q.id, { label: e.target.value }))} />
                      </Field>
                      <p className="text-xs text-muted-foreground">{CUSTOM_ANSWER_TYPES.find((item) => item.value === q.type)?.label ?? q.type}</p>
                      <label className="flex items-center gap-2 text-sm">
                        <Switch
                          checked={q.required}
                          disabled={disabled}
                          onCheckedChange={(next) => {
                            const updated = updateCustomQuestion(questions, q.id, { required: next });
                            onChange(followUp ? updateCustomQuestion(updated, followUp.id, { required: next }) : updated);
                          }}
                        />
                        Mandatory
                      </label>
                      {q.type === "yes_no" ? (
                        <label className="flex items-center gap-2 text-sm">
                          <Switch checked={!!followUp} disabled={disabled} onCheckedChange={(next) => onChange(setYesDescription(questions, q.id, next))} />
                          If they answer yes, ask for a description
                        </label>
                      ) : null}
                    </div>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${q.label}`} disabled={disabled} onClick={() => onChange(removeQuestion(questions, q.id))}>
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No extra questions yet.</p>
        )}
      </div>
    </div>
  );
}

function StandardRow({
  title,
  description,
  included,
  required,
  disabled,
  lockInclude,
  onInclude,
  onRequired,
}: {
  title: string;
  description: string;
  included: boolean;
  required: boolean;
  disabled?: boolean;
  lockInclude?: boolean;
  onInclude: (include: boolean) => void;
  onRequired: (required: boolean) => void;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {lockInclude ? null : (
            <label className="flex items-center gap-2">
              <Switch checked={included} disabled={disabled} onCheckedChange={onInclude} /> Ask this
            </label>
          )}
          <label className="flex items-center gap-2">
            <Switch checked={included && required} disabled={disabled || !included} onCheckedChange={onRequired} /> Mandatory
          </label>
        </div>
      </div>
    </div>
  );
}
