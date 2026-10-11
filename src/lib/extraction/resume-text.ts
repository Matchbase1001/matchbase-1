import { ALL_SKILLS } from "@/lib/domain/skills";

/**
 * Rule-based suggestions from resume text: keyword matching against a known
 * vocabulary plus date-range parsing. This is not AI and it does not read
 * files — the candidate pastes text and confirms each suggestion.
 *
 * Deliberately never extracted: date of birth, age, gender, nationality,
 * ethnicity, religion, marital status, photos, health or disability details.
 */

export interface Suggestion<T> {
  value: T;
  /** The snippet of text that triggered the suggestion. */
  evidence: string;
}

export interface ExperienceSuggestion {
  title: string;
  employer: string;
  startDate: string;
  endDate?: string;
}

export interface ResumeSuggestions {
  skills: Suggestion<string>[];
  qualifications: Suggestion<string>[];
  experience: Suggestion<ExperienceSuggestion>[];
  yearsExperience: Suggestion<number> | null;
}

/** Canonical qualification names with the patterns that indicate them. */
const QUALIFICATION_PATTERNS: [string, RegExp][] = [
  ["RSA", /\b(RSA|responsible service of alcohol)\b/i],
  ["RCG", /\b(RCG|responsible conduct of gambling)\b/i],
  ["Food Safety Supervisor", /\bfood safety supervisor\b/i],
  ["First Aid Certificate", /\bfirst[- ]aid\b/i],
  ["AHPRA Registration", /\bAHPRA\b/i],
  ["Certificate III in Individual Support", /\bcert(ificate)?\.? (III|3) in individual support\b/i],
  ["Certificate IV in Business Administration", /\bcert(ificate)?\.? (IV|4) in business administration\b/i],
  ["Forklift Licence", /\bforklift (licen[cs]e|ticket)\b|\bLF licen[cs]e\b/i],
  ["White Card", /\bwhite card\b/i],
  ["Working with Children Check", /\b(working with children check|WWCC)\b/i],
  ["Police check", /\bpolice (check|clearance)\b/i],
  ["Driver Licence", /\bdriver'?s? licen[cs]e\b/i],
  ["Early Childhood Education Diploma", /\bdiploma (of|in) early childhood\b/i],
  ["AWS Certified Cloud Practitioner", /\bAWS Certified Cloud Practitioner\b/i],
  ["Six Sigma Yellow Belt", /\bsix sigma yellow belt\b/i],
];

const SKILL_ALIASES: Record<string, string[]> = {
  "Customer service": ["customer service", "customer-facing", "serving customers"],
  "POS systems": ["pos", "point of sale", "point-of-sale"],
  Barista: ["barista", "espresso", "coffee machine"],
  "Microsoft Excel": ["excel", "spreadsheets"],
  "Node.js": ["node.js", "nodejs", "node js"],
  "Forklift operation": ["forklift"],
  "Pick and pack": ["pick and pack", "pick & pack", "picking and packing"],
  "Team leadership": ["team leadership", "team leader", "supervised a team", "led a team", "supervising staff"],
  "Cash handling": ["cash handling", "handling cash", "till", "cash register"],
};

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const DATE = String.raw`(?:(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+|(\d{1,2})\/)?((?:19|20)\d{2})`;
const RANGE = new RegExp(`${DATE}\\s*(?:-|–|—|to)\\s*(?:(present|current|now)|${DATE})`, "i");

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function snippet(text: string, index: number, length: number) {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + length + 30);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

function toIsoMonth(monthName: string | undefined, monthNum: string | undefined, year: string): string {
  const m = monthName ? (MONTHS[monthName.toLowerCase().slice(0, 4)] ?? MONTHS[monthName.toLowerCase().slice(0, 3)]) : monthNum ? Number(monthNum) : 1;
  return `${year}-${String(Math.min(12, Math.max(1, m))).padStart(2, "0")}-01`;
}

/** Splits "Title, Employer", "Title at Employer", "Title — Employer" or "Title | Employer". */
function splitRole(line: string): { title: string; employer: string } | null {
  const cleaned = line
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[,–—|-]\s*$/, "")
    .trim();
  const m = cleaned.match(/^(.{2,60}?)\s+(?:at|@)\s+(.{2,60})$/i) ?? cleaned.match(/^(.{2,60}?)\s*(?:,|–|—|\||-)\s*(.{2,60})$/);
  if (!m) return null;
  const title = m[1].trim();
  const employer = m[2].trim();
  if (!/[a-z]/i.test(title) || !/[a-z]/i.test(employer)) return null;
  return { title, employer };
}

/** Merges overlapping date ranges and returns total years, rounded down. */
export function totalYears(ranges: { start: string; end?: string }[], now = new Date()): number {
  const spans = ranges
    .map((r) => [Date.parse(r.start), r.end ? Date.parse(r.end) : now.getTime()] as const)
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [s, e] of spans) {
    if (!cur) cur = [s, e];
    else if (s <= cur[1]) cur[1] = Math.max(cur[1], e);
    else {
      total += cur[1] - cur[0];
      cur = [s, e];
    }
  }
  if (cur) total += cur[1] - cur[0];
  return Math.floor(total / (365.25 * 86_400_000));
}

export function suggestFromResumeText(text: string, known: { skills?: string[]; qualifications?: string[] } = {}, now = new Date()): ResumeSuggestions {
  const input = text.slice(0, 20_000);
  const haveSkill = new Set((known.skills ?? []).map((s) => s.toLowerCase()));
  const haveQual = new Set((known.qualifications ?? []).map((s) => s.toLowerCase()));

  const skills: Suggestion<string>[] = [];
  for (const skill of ALL_SKILLS) {
    if (haveSkill.has(skill.toLowerCase())) continue;
    const terms = SKILL_ALIASES[skill] ?? [skill.toLowerCase()];
    for (const term of terms) {
      const m = new RegExp(`(^|[^a-z])${escape(term)}($|[^a-z])`, "i").exec(input);
      if (m) {
        skills.push({ value: skill, evidence: snippet(input, m.index, m[0].length) });
        break;
      }
    }
  }

  const qualifications: Suggestion<string>[] = [];
  for (const [name, re] of QUALIFICATION_PATTERNS) {
    if (haveQual.has(name.toLowerCase())) continue;
    const m = re.exec(input);
    if (m) qualifications.push({ value: name, evidence: snippet(input, m.index, m[0].length) });
  }

  const experience: Suggestion<ExperienceSuggestion>[] = [];
  const lines = input.split(/\r?\n/).map((l) => l.trim());
  lines.forEach((line, i) => {
    const m = RANGE.exec(line);
    if (!m) return;
    const startDate = toIsoMonth(m[1], m[2], m[3]);
    const endDate = m[4] ? undefined : toIsoMonth(m[5], m[6], m[7]);
    if (endDate && endDate < startDate) return;
    const before = line.slice(0, m.index).trim();
    const role = splitRole(before) ?? (i > 0 ? splitRole(lines[i - 1]) : null);
    if (!role) return;
    experience.push({ value: { ...role, startDate, endDate }, evidence: line.length > 120 ? `${line.slice(0, 117)}…` : line });
  });

  const years = experience.length
    ? totalYears(
        experience.map((e) => ({ start: e.value.startDate, end: e.value.endDate })),
        now,
      )
    : 0;
  const yearsExperience = experience.length ? { value: years, evidence: `Total of ${experience.length} dated role${experience.length === 1 ? "" : "s"}, overlaps counted once` } : null;

  return { skills, qualifications, experience: experience.slice(0, 10), yearsExperience };
}
