import { CATALOG_SKILLS } from "@/lib/domain/skills";

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True when the catalog phrase appears as words in the candidate's own text. */
export function textMentionsSkill(text: string, skill: string): boolean {
  const hay = text.toLowerCase();
  const needle = skill.toLowerCase().trim();
  if (needle.length < 3) return false;
  return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(needle)}(?:[^a-z0-9]|$)`).test(hay);
}

/**
 * Skills named in text the candidate already wrote.
 * The result is only catalog phrases present in that text. Nothing is invented.
 */
export function suggestSkillsFromText(text: string, already: readonly string[] = [], vocabulary: readonly string[] = CATALOG_SKILLS): string[] {
  const have = new Set(already.map((skill) => skill.toLowerCase()));
  const hits: string[] = [];
  for (const skill of vocabulary) {
    if (have.has(skill.toLowerCase())) continue;
    if (!textMentionsSkill(text, skill)) continue;
    hits.push(skill);
    if (hits.length >= 8) break;
  }
  return hits;
}

/** Drops any name the model returned that was not already found in the candidate's text. */
export function keepKnownSuggestions(proposed: readonly string[], allowed: readonly string[]): string[] {
  const ok = new Set(allowed.map((skill) => skill.toLowerCase()));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of proposed) {
    const key = name.trim().toLowerCase();
    if (!ok.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(allowed.find((skill) => skill.toLowerCase() === key) ?? name.trim());
  }
  return out;
}

/**
 * A shorter summary built only by joining text the candidate already entered.
 * Returns null when there is nothing of theirs to reuse.
 */
export function suggestSummaryFromOwnText(parts: { headline: string; summary: string; responsibilities: string[] }): string | null {
  const own = [parts.summary.trim(), parts.headline.trim(), ...parts.responsibilities.map((line) => line.trim())].filter(Boolean);
  if (own.length === 0) return null;
  const joined = own.join(" ").replace(/\s+/g, " ").slice(0, 480).trim();
  if (!joined || joined === parts.summary.trim()) return null;
  return joined;
}
