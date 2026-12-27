import type { ApplicationQuestion, QuestionType } from "@/lib/domain/types";

export const CUSTOM_ANSWER_TYPES: { value: QuestionType; label: string }[] = [
  { value: "yes_no", label: "Yes / no" },
  { value: "short_text", label: "Short text" },
  { value: "long_text", label: "Long text" },
  { value: "single_choice", label: "Single choice" },
  { value: "multi_choice", label: "Multiple choice" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
];

export type CustomQuestionDraft = {
  label: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
  /** Yes/no only: answering yes opens a long description box. */
  askDescriptionIfYes?: boolean;
};

function reindex(questions: ApplicationQuestion[]): ApplicationQuestion[] {
  return questions.map((q, order) => ({ ...q, order }));
}

export function workRightsQuestion(questions: ApplicationQuestion[]) {
  return questions.find((q) => q.attribute === "work_rights");
}

export function availabilityQuestion(questions: ApplicationQuestion[]) {
  return questions.find((q) => q.attribute === "availability" || q.type === "availability_grid");
}

export function resumeQuestion(questions: ApplicationQuestion[]) {
  return questions.find((q) => q.type === "file");
}

/** Custom questions the employer wrote. Follow-up description boxes stay attached to their yes/no question. */
export function customQuestions(questions: ApplicationQuestion[]) {
  return questions.filter((q) => !q.attribute && q.type !== "file" && !q.showIf);
}

export function followUpFor(questions: ApplicationQuestion[], questionId: string) {
  return questions.find((q) => q.showIf?.questionId === questionId);
}

/** Availability and resume stay on every job application. Employers only choose whether each is mandatory. */
export function ensureStandardApplicationQuestions(questions: ApplicationQuestion[], jobKey: string): ApplicationQuestion[] {
  const withAvailability = availabilityQuestion(questions) ? questions : setAvailability(questions, true, true, jobKey);
  return setResumeRequired(withAvailability, resumeQuestion(withAvailability)?.required ?? true, jobKey);
}

/** Extra application items, excluding the set availability and resume inputs and yes-description follow-ups. */
export function extraApplicationQuestions(questions: ApplicationQuestion[]) {
  return questions.filter((q) => q.type !== "file" && q.type !== "availability_grid" && q.attribute !== "availability" && !q.showIf);
}

function insertBeforeResume(questions: ApplicationQuestion[], next: ApplicationQuestion[]): ApplicationQuestion[] {
  const resumeAt = questions.findIndex((q) => q.type === "file");
  const at = resumeAt === -1 ? questions.length : resumeAt;
  return reindex([...questions.slice(0, at), ...next, ...questions.slice(at)]);
}

export function setWorkRights(questions: ApplicationQuestion[], include: boolean, required: boolean, country: string, jobKey: string): ApplicationQuestion[] {
  const without = questions.filter((q) => q.attribute !== "work_rights");
  if (!include) return reindex(without);
  const existing = workRightsQuestion(questions);
  const question: ApplicationQuestion = existing
    ? { ...existing, required }
    : {
        id: `${jobKey}-work-rights`,
        label: `Do you have the right to work in ${country}?`,
        type: "yes_no",
        required,
        attribute: "work_rights",
        order: 0,
      };
  return insertBeforeResume(without, [question]);
}

export function setAvailability(questions: ApplicationQuestion[], include: boolean, required: boolean, jobKey: string): ApplicationQuestion[] {
  const without = questions.filter((q) => q.attribute !== "availability" && q.type !== "availability_grid");
  if (!include) return reindex(without);
  const existing = availabilityQuestion(questions);
  const question: ApplicationQuestion = existing
    ? { ...existing, required, type: "availability_grid", attribute: "availability" }
    : {
        id: `${jobKey}-availability`,
        label: "Your weekly availability",
        help: "Set the days and times you can usually work.",
        type: "availability_grid",
        required,
        attribute: "availability",
        order: 0,
      };
  return insertBeforeResume(without, [question]);
}

export function setResumeRequired(questions: ApplicationQuestion[], required: boolean, jobKey: string): ApplicationQuestion[] {
  const existing = resumeQuestion(questions);
  if (existing) return reindex(questions.map((q) => (q.id === existing.id ? { ...q, required, label: "Resume" } : q)));
  return reindex([
    ...questions,
    { id: `${jobKey}-resume`, label: "Resume", help: "PDF or DOCX, up to 4 MB.", type: "file", required, order: questions.length },
  ]);
}

export function addCustomQuestion(questions: ApplicationQuestion[], draft: CustomQuestionDraft, jobKey: string): ApplicationQuestion[] {
  const id = `${jobKey}-q${Math.random().toString(36).slice(2, 8)}`;
  const question: ApplicationQuestion = {
    id,
    label: draft.label.trim(),
    type: draft.type,
    required: draft.required,
    order: 0,
    ...(draft.type === "single_choice" || draft.type === "multi_choice" ? { options: draft.options ?? [] } : {}),
  };
  const added = [question];
  if (draft.type === "yes_no" && draft.askDescriptionIfYes) {
    added.push({
      id: `${id}-detail`,
      label: "Please describe",
      help: "Add a short description.",
      type: "long_text",
      required: draft.required,
      showIf: { questionId: id, equals: true },
      order: 0,
    });
  }
  return insertBeforeResume(questions, added);
}

export function removeQuestion(questions: ApplicationQuestion[], id: string): ApplicationQuestion[] {
  return reindex(questions.filter((q) => q.id !== id && q.showIf?.questionId !== id));
}

export function updateCustomQuestion(questions: ApplicationQuestion[], id: string, patch: Partial<ApplicationQuestion>): ApplicationQuestion[] {
  return questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
}

/** Keep a yes-description follow-up in step with its parent question. */
export function setYesDescription(questions: ApplicationQuestion[], questionId: string, on: boolean): ApplicationQuestion[] {
  const parent = questions.find((q) => q.id === questionId);
  if (!parent || parent.type !== "yes_no") return questions;
  const without = questions.filter((q) => q.showIf?.questionId !== questionId);
  if (!on) return reindex(without);
  const followUp: ApplicationQuestion = {
    id: `${questionId}-detail`,
    label: "Please describe",
    help: "Add a short description.",
    type: "long_text",
    required: parent.required,
    showIf: { questionId, equals: true },
    order: 0,
  };
  const at = without.findIndex((q) => q.id === questionId);
  return reindex([...without.slice(0, at + 1), followUp, ...without.slice(at + 1)]);
}

export function applicationSetupProblems(questions: ApplicationQuestion[]): string[] {
  const problems: string[] = [];
  if (!resumeQuestion(questions)) problems.push("Keep a resume question on the application.");
  for (const q of customQuestions(questions)) {
    if (q.label.trim().length < 2) problems.push("Each question needs at least 2 characters.");
    if ((q.type === "single_choice" || q.type === "multi_choice") && (q.options?.length ?? 0) < 2) {
      problems.push(`“${q.label || "Choice question"}” needs at least two options.`);
    }
  }
  return [...new Set(problems)];
}
