import { ALL_SKILLS, CATALOG_SKILLS, SKILL_CATALOG, SKILLS_BY_INDUSTRY } from "./skills";

/**
 * Shared skill language for candidates and employers.
 * A phrase matches a requirement when it is the same skill or belongs to the
 * same group, so "Stock inventory" satisfies "Stock control" and "Inventory control".
 */
interface SkillGroup {
  id: string;
  labels: string[];
  aliases: string[];
}

const RELATED: SkillGroup[] = [
  {
    id: "inventory",
    labels: ["Stock control", "Inventory control", "Inventory counts"],
    aliases: ["stock inventory", "stock management", "inventory management", "stocktake", "stock taking", "warehouse inventory", "inventory", "stock replenishment"],
  },
  {
    id: "customer_service",
    labels: ["Customer service"],
    aliases: ["customer support", "customer-facing", "serving customers", "guest service", "client service", "phone support", "complaint handling"],
  },
  {
    id: "cash",
    labels: ["Cash handling"],
    aliases: ["handling cash", "till", "cash register"],
  },
  {
    id: "pos",
    labels: ["POS systems"],
    aliases: ["pos", "point of sale", "point-of-sale"],
  },
  {
    id: "leadership",
    labels: ["Team leadership"],
    aliases: ["team leader", "team lead", "supervised a team", "led a team", "supervising staff", "people management"],
  },
  {
    id: "barista",
    labels: ["Barista"],
    aliases: ["espresso", "coffee machine"],
  },
  {
    id: "food",
    labels: ["Food handling"],
    aliases: ["food safety", "food hygiene"],
  },
  {
    id: "roster",
    labels: ["Rostering", "Scheduling"],
    aliases: ["roster management", "shift scheduling", "staff scheduling"],
  },
  {
    id: "excel",
    labels: ["Microsoft Excel"],
    aliases: ["excel", "spreadsheets", "ms excel"],
  },
  {
    id: "node",
    labels: ["Node.js"],
    aliases: ["nodejs", "node js"],
  },
  {
    id: "forklift",
    labels: ["Forklift operation"],
    aliases: ["forklift", "forklift licence", "forklift license"],
  },
  {
    id: "pick_pack",
    labels: ["Pick and pack"],
    aliases: ["pick & pack", "picking and packing", "order picking"],
  },
  {
    id: "react",
    labels: ["React"],
    aliases: ["react.js", "reactjs"],
  },
  {
    id: "typescript",
    labels: ["TypeScript"],
    aliases: ["ts"],
  },
  {
    id: "testing",
    labels: ["Testing"],
    aliases: ["unit testing", "software testing"],
  },
  {
    id: "sql",
    labels: ["SQL"],
    aliases: ["structured query language"],
  },
  {
    id: "manual_handling",
    labels: ["Manual handling"],
    aliases: ["manual handling training", "safe lifting"],
  },
  {
    id: "quality",
    labels: ["Quality inspection"],
    aliases: ["quality control", "quality checks"],
  },
  {
    id: "safety",
    labels: ["Safety compliance"],
    aliases: ["workplace safety", "whs", "ohs"],
  },
  {
    id: "reception",
    labels: ["Reception"],
    aliases: ["front desk", "receptionist"],
  },
  {
    id: "records",
    labels: ["Records management"],
    aliases: ["filing", "record keeping"],
  },
  {
    id: "driving",
    labels: ["Safe driving", "Route planning"],
    aliases: ["delivery driving", "delivery routes"],
  },
];

export function normaliseSkill(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function groups(): SkillGroup[] {
  const claimed = new Set(RELATED.flatMap((group) => [...group.labels, ...group.aliases].map(normaliseSkill)));
  const rest = Array.from(new Set([...ALL_SKILLS, ...CATALOG_SKILLS]))
    .filter((skill) => !claimed.has(normaliseSkill(skill)))
    .map((skill) => ({ id: normaliseSkill(skill).replace(/ /g, "_"), labels: [skill], aliases: [] as string[] }));
  return [...RELATED, ...rest];
}

const GROUPS = groups();

const PHRASE_INDEX = new Map<string, string>();
for (const group of GROUPS) {
  for (const phrase of [...group.labels, ...group.aliases]) {
    const key = normaliseSkill(phrase);
    if (key && !PHRASE_INDEX.has(key)) PHRASE_INDEX.set(key, group.id);
  }
}

function groupId(value: string): string | null {
  const key = normaliseSkill(value);
  if (!key) return null;
  const direct = PHRASE_INDEX.get(key);
  if (direct) return direct;
  // A longer phrase can contain a known alias ("experienced in stock inventory").
  let best: { id: string; length: number } | null = null;
  for (const [phrase, id] of PHRASE_INDEX) {
    if (phrase.length < 4) continue;
    const pattern = new RegExp(`(?:^| )${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: |$)`);
    if (pattern.test(key) && (!best || phrase.length > best.length)) best = { id, length: phrase.length };
  }
  return best?.id ?? null;
}

/** True when two skill phrases name the same skill or a related one. */
export function skillsRelated(a: string, b: string): boolean {
  if (normaliseSkill(a) === normaliseSkill(b)) return true;
  const left = groupId(a);
  const right = groupId(b);
  return left !== null && left === right;
}

export function matchedSkill(required: string, have: string[]): { skill: string; related: boolean } | null {
  const exact = have.find((skill) => normaliseSkill(skill) === normaliseSkill(required));
  if (exact) return { skill: exact, related: false };
  const related = have.find((skill) => skillsRelated(skill, required));
  return related ? { skill: related, related: true } : null;
}

/** Labels and aliases to include when searching a profile for a skill phrase. */
export function expandSkillTerms(skills: string[]): string[] {
  const ids = new Set(skills.map(groupId).filter((id): id is string => id !== null));
  const terms = new Set<string>();
  for (const group of GROUPS) {
    if (!ids.has(group.id)) continue;
    for (const phrase of [...group.labels, ...group.aliases]) terms.add(phrase);
  }
  return [...terms];
}

export interface SkillChoice {
  label: string;
  category: string;
  /** Shown when the search words match a different name for this skill. */
  matchedAs?: string;
}

const CATEGORY_OF = new Map<string, string>();
for (const group of SKILL_CATALOG) {
  for (const skill of group.skills) {
    if (!CATEGORY_OF.has(normaliseSkill(skill))) CATEGORY_OF.set(normaliseSkill(skill), group.category);
  }
}

export function skillCategories(): string[] {
  return SKILL_CATALOG.map((group) => group.category);
}

export function skillsInCategory(category: string): string[] {
  return SKILL_CATALOG.find((group) => group.category === category)?.skills ?? [];
}

function categoryFor(label: string): string {
  return CATEGORY_OF.get(normaliseSkill(label)) ?? "Other";
}

function choice(label: string, query: string): SkillChoice {
  const group = GROUPS.find((item) => item.labels.some((itemLabel) => normaliseSkill(itemLabel) === normaliseSkill(label)));
  const q = normaliseSkill(query);
  const alias = group?.aliases.find((phrase) => {
    const normalised = normaliseSkill(phrase);
    return q.length > 0 && normalised !== normaliseSkill(label) && q.split(" ").every((token) => normalised.includes(token));
  });
  return { label, category: categoryFor(label), matchedAs: alias };
}

/** Canonical names a typed query could mean. Empty query returns nothing; browse the catalogue instead. */
export function searchSkills(query: string, exclude: string[] = [], limit = 30): string[] {
  return searchSkillChoices(query, exclude, limit).map((item) => item.label);
}

export function searchSkillChoices(query: string, exclude: string[] = [], limit = 30): SkillChoice[] {
  const q = normaliseSkill(query);
  const tokens = q.split(" ").filter((token) => token.length > 1);
  if (tokens.length === 0) return [];
  const hits: SkillChoice[] = [];
  for (const group of GROUPS) {
    const phrases = [...group.labels, ...group.aliases].map(normaliseSkill);
    if (!phrases.some((phrase) => tokens.every((token) => phrase.includes(token)))) continue;
    for (const label of group.labels) {
      if (exclude.some((skill) => normaliseSkill(skill) === normaliseSkill(label) || skillsRelated(skill, label))) continue;
      if (hits.some((item) => item.label === label)) continue;
      hits.push(choice(label, query));
    }
  }
  return hits.slice(0, limit);
}

const STARTER_SKILLS = ["Customer service", "Stock control", "Cash handling", "Team leadership", "Manual handling", "Microsoft Excel", "React", "Food handling"];

/** Skills employers already filter on, preferring the industries implied by the profile. */
export function suggestSkills(current: string[], limit = 8): string[] {
  const industries = Object.entries(SKILLS_BY_INDUSTRY)
    .filter(([, skills]) => skills.some((skill) => current.some((have) => skillsRelated(have, skill))))
    .map(([industry]) => industry);
  const pool = industries.length > 0 ? industries.flatMap((industry) => SKILLS_BY_INDUSTRY[industry]) : STARTER_SKILLS;
  const out: string[] = [];
  for (const skill of pool) {
    if (out.length >= limit) break;
    if (current.some((have) => skillsRelated(have, skill))) continue;
    if (!out.includes(skill)) out.push(skill);
  }
  return out;
}

/** Phrases resume text can use to suggest one canonical skill. Shared aliases attach to the group's first label. */
export function termsForSkill(label: string): string[] {
  const group = GROUPS.find((item) => item.labels.includes(label));
  const aliases = group && group.labels[0] === label ? group.aliases : [];
  return [label.toLowerCase(), ...aliases.map((alias) => alias.toLowerCase())];
}
