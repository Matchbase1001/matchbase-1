/** Structured reference questions: the same for every referee, job-related only. */
export const REFERENCE_QUESTIONS = [
  { id: "relationship", label: "How do you know them, and for how long?", kind: "text" },
  { id: "reliability", label: "How reliable were they (turning up on time, covering shifts)?", kind: "rating" },
  { id: "customers", label: "How were they with customers and teammates?", kind: "rating" },
  { id: "strengths", label: "What were they best at?", kind: "text" },
  { id: "improve", label: "What could they work on?", kind: "text" },
  { id: "rehire", label: "Would you hire them again?", kind: "choice", options: ["Yes", "Maybe", "No"] },
] as const;

export type ReferenceQuestionId = (typeof REFERENCE_QUESTIONS)[number]["id"];

export interface ReferenceCheck {
  id: string;
  orgId: string;
  applicationId: string;
  refereeName: string;
  refereeEmail: string;
  relationship: string;
  status: "requested" | "completed";
  answers: Partial<Record<ReferenceQuestionId, string>>;
  requestedBy: string;
  createdAt: string;
  completedAt?: string;
}
