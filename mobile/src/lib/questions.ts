import type { AnswerValue, ApplicationQuestion } from "@domain/types";

/** Mirrors visibleQuestions() in src/lib/forms/questions.ts. The server re-applies the same rule on submit. */
export function visibleQuestions(questions: ApplicationQuestion[], answers: Record<string, AnswerValue>): ApplicationQuestion[] {
  return [...questions]
    .sort((a, b) => a.order - b.order)
    .filter((q) => {
      if (!q.showIf) return true;
      const v = answers[q.showIf.questionId];
      return v === q.showIf.equals || String(v) === String(q.showIf.equals);
    });
}

export function isBlank(v: AnswerValue | undefined): boolean {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}
