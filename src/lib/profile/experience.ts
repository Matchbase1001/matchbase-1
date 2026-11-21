import type { EvidenceSource, ExperienceEntry } from "@/lib/domain/types";

export interface ExperienceDraft {
  id?: string;
  title: string;
  employer: string;
  industry: string;
  startDate: string;
  endDate?: string;
  responsibilities: string;
  achievements?: string;
  skills?: string[];
}

function day(value?: string) {
  return value?.slice(0, 10) || undefined;
}

/**
 * Writes edited roles back onto the profile.
 * A change to the employer, title, or dates drops a previous confirmation.
 * Skills added on a role are also added to the profile list. Removing a role skill does not remove the profile skill.
 */
export function mergeExperience(prior: readonly ExperienceEntry[], incoming: readonly ExperienceDraft[], idFor: (prefix: string) => string): ExperienceEntry[] {
  return incoming.map((entry) => {
    const previous = prior.find((item) => item.id === entry.id);
    const startDate = day(entry.startDate) ?? entry.startDate;
    const endDate = day(entry.endDate);
    const identitySame =
      previous &&
      previous.title === entry.title &&
      previous.employer === entry.employer &&
      day(previous.startDate) === startDate &&
      day(previous.endDate) === endDate;
    const detailsSame =
      identitySame &&
      previous.industry === entry.industry &&
      previous.responsibilities === entry.responsibilities &&
      (previous.achievements ?? "") === (entry.achievements ?? "") &&
      (previous.skills ?? []).join("\n") === (entry.skills ?? []).join("\n");
    const source: EvidenceSource = detailsSame && previous ? previous.source : "self_reported";
    return {
      id: previous?.id ?? idFor("exp"),
      title: entry.title,
      employer: entry.employer,
      industry: entry.industry,
      startDate: identitySame && previous ? previous.startDate : startDate,
      endDate,
      responsibilities: entry.responsibilities,
      achievements: entry.achievements?.trim() || undefined,
      skills: uniqueSkills(entry.skills ?? []),
      source: identitySame && previous ? previous.source : source,
      verification: identitySame && previous ? previous.verification : undefined,
    };
  });
}

export function uniqueSkills(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function addRoleSkillsToProfile(profileSkills: readonly string[], roles: readonly { skills?: string[] }[]): string[] {
  return uniqueSkills([...profileSkills, ...roles.flatMap((role) => role.skills ?? [])]);
}
