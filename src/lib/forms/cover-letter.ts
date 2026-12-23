/** Stable application answer key for a pasted or typed cover letter. */
export const COVER_LETTER_ANSWER_ID = "cover-letter";

export const COVER_LETTER_MAX_CHARS = 8000;

export function coverLetterText(answers: Record<string, unknown> | undefined): string {
  const value = answers?.[COVER_LETTER_ANSWER_ID];
  return typeof value === "string" ? value.trim() : "";
}
