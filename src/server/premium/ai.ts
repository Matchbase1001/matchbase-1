import "server-only";
import { env } from "@/config/env";
import { newId } from "@/server/util/ids";
import { assertAiCapacity } from "@/server/premium/access";
import { saveAiUsage } from "@/server/premium/store";

const RULE = "Use only the facts in the JSON. Do not add employers, dates, qualifications, salaries, or outcomes that are not in the JSON. Do not promise a job, an interview result, or an ATS score. If a fact is missing, say it is not on the profile.";

export async function premiumText(args: { candidateId: string; userId: string; feature: string; task: string; facts: unknown; maxChars?: number }): Promise<string> {
  await assertAiCapacity(args.candidateId, args.feature);
  const prompt = `${RULE}\n\nTask: ${args.task}\n\nFacts:\n${JSON.stringify(args.facts).slice(0, args.maxChars ?? 20000)}`;
  const text = env.AI_PROVIDER === "anthropic" ? await anthropic(prompt) : await openai(prompt);
  if (!text.trim()) throw new Error("The model returned an empty reply.");
  await saveAiUsage({ id: newId("aiu"), candidateId: args.candidateId, userId: args.userId, feature: args.feature, at: new Date().toISOString() });
  return text.trim();
}

async function openai(prompt: string): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.AI_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0.2, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) throw new Error(`OpenAI returned ${res.status}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return json.choices?.[0]?.message?.content ?? "";
}

async function anthropic(prompt: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.AI_API_KEY ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-3-5-haiku-latest", max_tokens: 1800, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) throw new Error(`Anthropic returned ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return json.content?.find((part) => part.type === "text")?.text ?? "";
}
