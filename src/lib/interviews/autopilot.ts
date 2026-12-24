/**
 * Hiring Autopilot for one job. With it on:
 *  - an applicant who meets every must-have and scores at least `minScore`
 *    is shortlisted and offered an interview time straight away (on the
 *    confirmation screen, plus a notification/email), while seats are free;
 *  - applicants whose must-haves are unknown are asked the missing questions;
 *  - the employer can run it over everyone already in the list, best first.
 * The employer's own must-haves and priorities decide; nobody is rejected
 * automatically.
 */
import type { MatchResult } from "@/lib/domain/types";

export interface AutopilotSettings {
  enabled: boolean;
  /** Lowest score (0–100) that gets an instant interview invitation. */
  minScore: number;
  /** Ask applicants with unknown must-haves the missing questions. */
  askMissing: boolean;
  /** Applications already invited to book (so nobody is emailed twice). */
  invited: string[];
  lastRunAt?: string;
}

export const DEFAULT_AUTOPILOT: AutopilotSettings = { enabled: false, minScore: 70, askMissing: true, invited: [] };

export type AutopilotAction = "invite" | "ask" | null;

export function autopilotAction(s: AutopilotSettings, m: Pick<MatchResult, "essential" | "preferenceScore">): AutopilotAction {
  if (!s.enabled) return null;
  if (m.essential === "meets" && (m.preferenceScore ?? 100) >= s.minScore) return "invite";
  if (s.askMissing && (m.essential === "insufficient_info" || m.essential === "needs_review")) return "ask";
  return null;
}
