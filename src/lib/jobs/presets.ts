import type { AttributeKey, EmploymentType, Requirement } from "@/lib/domain/types";
import type { JobDetailsInput } from "./schema";

/**
 * Ready-made setups for high-volume event hiring, starting with the BTS
 * pop-up at the Royal Exhibition Building. A preset fills the job details,
 * the requirements and (through buildDefaultQuestions) the application form,
 * so every applicant answers the same graded questions and the ranking can
 * tell 10,000 people apart.
 *
 * Graded questions matter: a yes/no "Do you have retail experience?" gives
 * nearly everyone the same score. Months of experience, events worked and a
 * merch-knowledge checklist spread people out.
 */

export interface EventInfo {
  /** Shown in titles and questions, e.g. "BTS pop-up". */
  name: string;
  venue: string;
  /** Suburb and postcode, as the location picker stores it. */
  locationLabel: string;
  city: string;
  lat: number;
  lng: number;
  /** First and last event day, YYYY-MM-DD. */
  firstDay: string;
  lastDay: string;
}

export const BTS_POPUP_EVENT: EventInfo = {
  name: "BTS pop-up",
  venue: "Royal Exhibition Building",
  locationLabel: "Carlton 3053",
  city: "Melbourne",
  lat: -37.8047,
  lng: 144.9717,
  firstDay: "2027-02-04",
  lastDay: "2027-02-16",
};

/** "Thu 4 Feb" for every day of the event. */
export function eventDayLabels(event: Pick<EventInfo, "firstDay" | "lastDay">): string[] {
  const out: string[] = [];
  const end = Date.parse(`${event.lastDay}T00:00:00Z`);
  for (let t = Date.parse(`${event.firstDay}T00:00:00Z`); t <= end && out.length < 40; t += 86_400_000) {
    out.push(new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(t)));
  }
  return out;
}

function dateRangeText(event: EventInfo): string {
  const fmt = (d: string) => new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  return `${fmt(event.firstDay)} – ${fmt(event.lastDay)}`;
}

/** What knowing the merch looks like on the shop floor. More ticks rank higher. */
export const MERCH_KNOWLEDGE_OPTIONS = [
  "I can name the BTS members and recent albums",
  "I know how album versions, photocards and random packs work",
  "I've bought official K-pop merch (albums, light sticks, photocards)",
  "I've been to a K-pop concert, fan event or pop-up store",
  "I follow official K-pop updates (for example Weverse)",
];

type RoleKey = "retail" | "crowd" | "stock" | "lead";

interface RoleSpec {
  key: RoleKey;
  title: string;
  summary: string;
  duties: string[];
  positions: number;
  /** Preferred-criteria weights; they add up to 100. */
  weights: { retail: number; events: number; merch: number; lead?: number };
}

const ROLES: RoleSpec[] = [
  {
    key: "retail",
    title: "Retail & Cashier",
    summary: "Serve fans at the merch counters, handle card and cash payments, and keep the shop floor stocked and tidy.",
    duties: ["Serve customers and process sales on the POS", "Explain product versions and purchase limits", "Restock displays and keep the floor tidy"],
    positions: 160,
    weights: { retail: 50, events: 20, merch: 30 },
  },
  {
    key: "crowd",
    title: "Queue & Crowd Host",
    summary: "Welcome fans, manage the queue and entry times, and keep the line moving safely and calmly.",
    duties: ["Run the entry queue and time slots", "Answer questions and give directions", "Keep walkways clear and report safety issues"],
    positions: 80,
    weights: { retail: 25, events: 55, merch: 20 },
  },
  {
    key: "stock",
    title: "Stock & Runner",
    summary: "Move stock from the storeroom to the floor, count deliveries and keep every product version where it should be.",
    duties: ["Receive and count deliveries", "Run stock to the counters during peaks", "Keep the storeroom organised by product and version"],
    positions: 45,
    weights: { retail: 35, events: 25, merch: 40 },
  },
  {
    key: "lead",
    title: "Team Leader",
    summary: "Lead a team of 10–20 staff on shift: briefings, breaks, problem-solving and handover to the next shift.",
    duties: ["Brief and support your team each shift", "Plan breaks and cover gaps", "Handle escalations and complete shift reports"],
    positions: 15,
    weights: { retail: 25, events: 20, merch: 10, lead: 45 },
  },
];

export interface JobPreset {
  key: string;
  label: string;
  description: string;
  details: (base: JobDetailsInput) => JobDetailsInput;
  requirements: () => Requirement[];
}

let counter = 0;
const rid = (key: string) => `req_${key}_${Date.now().toString(36)}${(counter++).toString(36)}`;

function req(r: Omit<Requirement, "id" | "order" | "weight"> & { weight?: number }): Requirement {
  return { id: rid(r.attribute.replace("custom:", "")), order: 0, weight: r.kind === "preferred" ? (r.weight ?? 0) : 0, ...r };
}

function eventRequirements(event: EventInfo, role: RoleSpec): Requirement[] {
  const days = eventDayLabels(event);
  const essentials: Requirement[] = [
    req({ kind: "essential", label: "Right to work in Australia", attribute: "work_rights", spec: { type: "yes_no", expected: true }, rationale: "Required by law for all employees." }),
    req({
      kind: "essential",
      label: `Available every event day (${dateRangeText(event)})`,
      prompt: `Which ${event.name} days can you work? Shifts are rostered across the whole event.`,
      attribute: "custom:event_days",
      spec: { type: "multi_choice", options: days, accepted: days, minMatches: days.length },
      rationale: "The team is rostered across the whole event, so every day is needed.",
    }),
    req({
      kind: "essential",
      label: `Can get to the ${event.venue} for every shift`,
      prompt: `Can you get to the ${event.venue} (${event.locationLabel}) for every shift, including early starts and late finishes?`,
      attribute: "custom:venue_travel",
      spec: { type: "yes_no", expected: true },
      rationale: "Shifts start and finish at the venue.",
    }),
    req({
      kind: "essential",
      label: "Some paid work experience",
      prompt: "How many months of paid work experience do you have, in any job?",
      attribute: "custom:work_months",
      spec: { type: "numeric", min: 1, unit: "months" },
      rationale: "The event is busy from the first shift, so some work experience is needed.",
    }),
  ];
  const preferred: Requirement[] = [
    req({
      kind: "preferred",
      weight: role.weights.retail,
      label: "Retail or customer service experience",
      prompt: "How many months of retail, cashier, hospitality or customer service experience do you have?",
      attribute: "custom:retail_months",
      spec: { type: "numeric", min: 36, unit: "months" },
      rationale: "Scored up to 3 years; more experience ranks higher.",
    }),
    req({
      kind: "preferred",
      weight: role.weights.events,
      label: "Event or crowd experience",
      prompt: "How many events, concerts, festivals or sporting events have you worked at (any role)?",
      attribute: "custom:events_worked",
      spec: { type: "numeric", min: 20, unit: "events" },
      rationale: "Scored up to 20 events; more ranks higher.",
    }),
    req({
      kind: "preferred",
      weight: role.weights.merch,
      label: "K-pop and BTS merch knowledge",
      prompt: "Which of these are true for you? Tick all that apply.",
      attribute: "custom:merch_knowledge",
      spec: { type: "multi_choice", options: MERCH_KNOWLEDGE_OPTIONS, accepted: MERCH_KNOWLEDGE_OPTIONS, minMatches: MERCH_KNOWLEDGE_OPTIONS.length },
      rationale: "Fans ask about versions and limits; product knowledge helps.",
    }),
  ];
  if (role.weights.lead) {
    preferred.push(
      req({
        kind: "preferred",
        weight: role.weights.lead,
        label: "Team leading experience",
        prompt: "How many months have you led or supervised a team (shift lead, supervisor, manager)?",
        attribute: "custom:lead_months",
        spec: { type: "numeric", min: 24, unit: "months" },
        rationale: "Scored up to 2 years; more ranks higher.",
      }),
    );
  }
  return [...essentials, ...preferred].map((r, i) => ({ ...r, order: i }));
}

function eventPreset(event: EventInfo, role: RoleSpec): JobPreset {
  return {
    key: `bts-${role.key}`,
    label: `${event.name}: ${role.title}`,
    description: `${role.positions} positions · ${role.summary}`,
    details: (base) => ({
      ...base,
      title: `${role.title} — ${event.name}, ${event.venue}`,
      department: event.name,
      industry: "Retail",
      employmentTypes: ["casual"] as EmploymentType[],
      positions: role.positions,
      description: `${role.summary}\n\nThe ${event.name} runs every day from ${dateRangeText(event)} at the ${event.venue}, Melbourne. Shifts are rostered across the whole event. Training is provided before the first day.`,
      responsibilities: role.duties,
      locationLabel: event.locationLabel,
      city: event.city,
      country: "Australia",
      lat: event.lat,
      lng: event.lng,
      arrangement: "onsite",
      currency: "AUD",
      period: "hour",
      startDate: event.firstDay,
      includeStartDate: true,
    }),
    requirements: () => eventRequirements(event, role),
  };
}

export const JOB_PRESETS: JobPreset[] = ROLES.map((role) => eventPreset(BTS_POPUP_EVENT, role));

/**
 * Organisations that see the BTS pop-up setups. They name an unannounced
 * event and its dates, so other employers on the site don't see them.
 * Demo mode shows them to everyone, for trying them out.
 */
const PRESET_ORG_IDS = new Set(["org_530c3f6faf7c4c8f"]);

export function presetKeysForOrg(orgId: string, demo: boolean): string[] {
  return demo || PRESET_ORG_IDS.has(orgId) ? JOB_PRESETS.map((p) => p.key) : [];
}

/** For tests and tooling: the attribute keys a preset's form must ask about. */
export function presetAttributes(preset: JobPreset): AttributeKey[] {
  return preset.requirements().map((r) => r.attribute);
}
