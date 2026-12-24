"use server";

/**
 * AI rewrite of an applicant's screening brief. Only the job's requirement
 * labels and how this applicant matched them are sent: no name, contact
 * details, photo, age, gender or anything else about the person.
 */
import { env, integrations } from "@/config/env";
import { screeningBrief, type ScreeningBrief } from "@/lib/matching/screening-brief";
import { requireEmployer } from "@/server/auth/session";
import { loadApplicationReview } from "@/server/queries/hiring-data";
import { getMessagingRepo } from "@/server/db";
import { sendChatMessage } from "./chat";
import { run, UserFacingError, type ActionResult } from "./result";

async function complete(prompt: string): Promise<string> {
  if (env.AI_PROVIDER === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.AI_API_KEY ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 700, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`AI returned ${res.status}`);
    const json = (await res.json()) as { content?: { type: string; text?: string }[] };
    return json.content?.find((p) => p.type === "text")?.text ?? "";
  }
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.AI_API_KEY ?? ""}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0.2, messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`AI returned ${res.status}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return json.choices?.[0]?.message?.content ?? "";
}

export async function aiScreeningBrief(applicationId: string): Promise<ActionResult<ScreeningBrief & { ai: boolean }>> {
  return run(async () => {
    const ctx = await requireEmployer("applications:view");
    const review = await loadApplicationReview(ctx, applicationId);
    const base = screeningBrief(review.match);
    if (!integrations.ai) return { ...base, ai: false };
    const facts = {
      job: review.job.title,
      score: review.match.preferenceScore,
      mustHaves: review.match.essential,
      criteria: review.match.criteria.map((c) => ({ requirement: c.label, kind: c.kind === "essential" ? "must have" : "priority", weight: c.weight, status: c.status, note: c.explanation })),
    };
    const prompt = `You help an Australian employer screen job applicants fairly. Using ONLY the facts below (requirements and how this applicant matched them), write:
1) exactly two short lines explaining why this applicant ranks where they do (strengths on the highest-weighted priorities first, then what still needs checking), and
2) exactly three interview questions that check what is unknown or only partly met, then the top priority.
Never mention or ask about age, gender, race, religion, disability, pregnancy, family, health or anything not in the facts. Plain Australian English. Reply as JSON: {"why":["line 1","line 2"],"questions":["q1","q2","q3"]}.
Facts: ${JSON.stringify(facts)}`;
    try {
      const text = await complete(prompt);
      const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { why?: string[]; questions?: string[] };
      if (json.why?.length === 2 && json.questions?.length === 3) return { why: [String(json.why[0]), String(json.why[1])] as [string, string], questions: json.questions.map(String), ai: true };
    } catch {
      /* fall back to the built-in brief */
    }
    throw new UserFacingError("The AI couldn't write a brief just now. The built-in one above is still accurate.");
  });
}

/**
 * Send the brief's questions to the applicant in writing (their Matchbase
 * messages, with a notification), so answers arrive before the interview.
 * Replies show in this applicant's chat.
 */
export async function sendFollowUpQuestions(input: { applicationId: string; questions?: string[] }): Promise<ActionResult<{ sent: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("clarifications:send");
    const review = await loadApplicationReview(ctx, input.applicationId);
    const qs = (input.questions?.length ? input.questions : screeningBrief(review.match).questions).map((q) => q.trim()).filter(Boolean).slice(0, 5);
    if (!qs.length) throw new UserFacingError("There are no questions to send.");
    const convo = await getMessagingRepo().ensureHiringConversation(ctx.org.id, review.application.candidateId);
    const body = `Thanks for applying for ${review.job.title}. A few quick questions so we can get to know you before the interview:\n\n${qs.map((q, i) => `${i + 1}. ${q}`).join("\n")}\n\nJust reply here when you have a moment.`;
    const res = await sendChatMessage(convo.id, body);
    if (!res.ok) throw new UserFacingError(res.error);
    return { sent: qs.length };
  });
}
