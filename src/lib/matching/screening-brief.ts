/**
 * A short screening brief for one applicant, built only from the job's own
 * requirements and how this applicant matched them (no name, photo, age or
 * any other personal attribute):
 *  - two lines on why they rank where they do (strengths on the employer's
 *    highest priorities, then the gaps or open questions), and
 *  - three interview questions aimed at what is still unknown or only
 *    partly met, then at the employer's top priority.
 * Instant and free at any volume; the employer can ask for an AI rewrite.
 */
import type { CriterionResult, MatchResult } from "@/lib/domain/types";

export interface ScreeningBrief {
  why: [string, string];
  questions: string[];
}

const byWeight = (a: CriterionResult, b: CriterionResult) => b.weight - a.weight;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
// Lower-case the first letter for mid-sentence use, but keep acronyms (RSA, WWCC) as they are.
const lower = (s: string) => (/^[A-Z][A-Z]/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

function questionFor(c: CriterionResult): string {
  const l = lower(c.label);
  const t = `${c.label} ${c.explanation}`.toLowerCase();
  if (c.status === "unknown") {
    if (/avail|shift|weekend|saturday|sunday|roster/.test(t)) return `Can you confirm you can work ${l}? Is anything likely to change that?`;
    if (/licen|certif|rsa|wwcc|first aid|qualif/.test(t)) return `Do you hold ${l}? Is it current, and when does it expire?`;
    if (/right to work|work rights|visa|authoris/.test(t)) return "Do you have the right to work in Australia for the whole period of this role?";
    if (/start/.test(t)) return "When is the earliest you could start?";
    return `Can you tell me about ${l}?`;
  }
  if (c.status === "partial" || c.status === "needs_review") {
    if (/\bstart/i.test(c.label)) return "Your start date is a little later than we'd like. When is the earliest you could start, and is that flexible?";
    if (/avail|shift|weekend|roster/.test(t)) return `You can cover some of ${l}. Which parts can't you do, and could that change?`;
    if (/experience|years/.test(t)) return `Tell me about your experience related to ${l}. What was the busiest or hardest day you handled?`;
    return `You partly match "${c.label}". What would help you fully meet it?`;
  }
  if (/experience|years|retail|hospitality|customer/.test(t)) return `Tell me about a time you handled a very busy shift or a difficult customer. What did you do?`;
  if (/avail|shift|weekend/.test(t)) return `This role relies on ${l}. How do you get to work, and how reliable is that late at night or on weekends?`;
  return `"${c.label}" matters most for this role. Can you give a recent example that shows it?`;
}

export function screeningBrief(match: Pick<MatchResult, "essential" | "preferenceScore" | "criteria">, rank?: { position: number; of: number }): ScreeningBrief {
  const prefs = match.criteria.filter((c) => c.kind === "preferred").sort(byWeight);
  const ess = match.criteria.filter((c) => c.kind === "essential");
  const strengths = prefs.filter((c) => c.status === "met").map((c) => lower(c.label));
  const gaps = prefs.filter((c) => c.status === "not_met").map((c) => lower(c.label));
  const partial = prefs.filter((c) => c.status === "partial").map((c) => lower(c.label));
  const unknownEss = ess.filter((c) => c.status === "unknown" || c.status === "needs_review").map((c) => lower(c.label));
  const failedEss = ess.filter((c) => c.status === "not_met").map((c) => lower(c.label));

  const where = rank ? `Ranks ${rank.position} of ${rank.of}` : "Scores";
  const score = match.preferenceScore != null ? ` with ${match.preferenceScore}/100` : "";
  const line1 =
    match.essential === "does_not_meet"
      ? `Doesn't meet the must-have${failedEss.length > 1 ? "s" : ""}: ${list(failedEss)}. Review before any decision.`
      : strengths.length
        ? `${where}${score}: meets your ${list(strengths.slice(0, 3))}${strengths.length > 3 ? ` and ${strengths.length - 3} more` : ""}.`
        : `${where}${score}: none of your priorities are confirmed yet.`;
  const open = [...unknownEss.map((x) => `${x} (unknown)`), ...partial.map((x) => `${x} (partly)`), ...gaps.slice(0, 2).map((x) => `${x} (not met)`)];
  const line2 = open.length ? `To check: ${list(open.slice(0, 3))}.` : match.essential === "meets" ? "Meets every must-have; nothing left to confirm." : "Must-haves still need confirming.";

  const targets = [
    ...ess.filter((c) => c.status === "unknown" || c.status === "needs_review"),
    ...prefs.filter((c) => c.status === "unknown" || c.status === "partial" || c.status === "needs_review"),
    ...prefs.filter((c) => c.status === "met"),
    ...prefs.filter((c) => c.status === "not_met"),
  ];
  const questions: string[] = [];
  for (const c of targets) {
    const q = questionFor(c);
    if (!questions.includes(q)) questions.push(q);
    if (questions.length === 3) break;
  }
  const fallback = ["What interests you about this role?", "Tell me about a time you worked well in a busy team.", "Which days and times suit you best, and what would stop you working a shift?"];
  for (const q of fallback) if (questions.length < 3 && !questions.includes(q)) questions.push(q);
  return { why: [line1, line2], questions };
}
