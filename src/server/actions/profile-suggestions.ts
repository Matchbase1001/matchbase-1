"use server";

import { env, integrations } from "@/config/env";
import { keepKnownSuggestions, suggestSkillsFromText } from "@/lib/profile/skill-suggestions";
import { requireCandidate } from "@/server/auth/session";
import { run, type ActionResult } from "./result";

/** Catalog skills named in text the candidate already wrote. A model may only narrow that list. */
export async function suggestProfileSkills(text: string, already: string[]): Promise<ActionResult<string[]>> {
  return run(async () => {
    await requireCandidate();
    const source = text.slice(0, 2000);
    const found = suggestSkillsFromText(source, already);
    if (!integrations.ai || found.length === 0) return found;
    const narrowed = await narrowWithModel(source, found);
    return keepKnownSuggestions(narrowed, found);
  });
}

async function narrowWithModel(text: string, allowed: string[]): Promise<string[]> {
  const prompt = `Return a JSON array containing only skills from this list that the text literally mentions: ${allowed.join(", ")}. Text: ${text}. Do not add any other skill.`;
  try {
    const content = env.AI_PROVIDER === "anthropic" ? await anthropic(prompt) : await openai(prompt);
    const parsed = JSON.parse(content.match(/\[[\s\S]*\]/)?.[0] ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : allowed;
  } catch {
    return allowed;
  }
}

async function openai(prompt: string): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.AI_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) return "[]";
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return json.choices?.[0]?.message?.content ?? "[]";
}

async function anthropic(prompt: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.AI_API_KEY ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-3-5-haiku-latest", max_tokens: 300, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) return "[]";
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return json.content?.find((part) => part.type === "text")?.text ?? "[]";
}
