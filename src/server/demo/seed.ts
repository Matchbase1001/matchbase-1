import type {
  Application,
  ApplicationSource,
  AvailabilitySlot,
  Candidate,
  ClarificationRequest,
  Conversation,
  DayAvailability,
  EmploymentType,
  ExperienceEntry,
  Facts,
  Interview,
  Job,
  Notification,
  OrgMember,
  Organisation,
  PipelineStage,
  QualificationFact,
  Requirement,
  RequirementSpec,
  StageChange,
  User,
  WeeklyAvailability,
  Weekday,
  WorkArrangement,
  PayPeriod,
  AttributeKey,
} from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { DEFAULT_PIPELINE } from "@/lib/domain/labels";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { DEFAULT_PLANS } from "@/lib/billing/plans";
import { buildDefaultQuestions, profileToFacts } from "@/lib/forms/questions";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { applyClarificationAnswer } from "@/lib/matching/clarification";
import { hashPassword } from "@/server/auth/password";
import { ensureAccessModel, type DemoMemberProfile } from "./access-backfill";
import { ensureOrgVerification } from "./org-backfill";
import { ensureWorkforce } from "./workforce-backfill";
import { createRng, type Rng } from "./random";
import { findLocalityBySuburb, localityLabel } from "@/lib/geo/au-localities";
import { CITIES, FIRST_NAMES, LAST_NAMES, PREVIOUS_EMPLOYERS, SKILLS_BY_INDUSTRY, TITLES_BY_INDUSTRY, type DemoCity } from "./catalog";
import { DEMO_STATE_VERSION, type DemoState } from "./state";

export const DEMO_PASSWORD = "matchbase-demo";

/** Clickable demo account for the Matchbase Admin Portal. Distinct from the env-provisioned portal bootstrap. */
export const DEMO_PORTAL_EMAIL = "admin@matchbase.demo";

/** Personal passcodes and contact details for the Northwind demo team (fictional). */
export const DEMO_MEMBER_PROFILES: Record<string, DemoMemberProfile> = {
  usr_maya: { passcode: "1234", phone: "+61 400 555 101", legalName: "Maya Lin Chen" },
  usr_daniel: { passcode: "2345", phone: "+61 400 555 102", legalName: "Daniel Okafor" },
  usr_priya: { passcode: "3456", phone: "+61 400 555 103", legalName: "Priya Raman" },
  // Fresh employer account for clean employer-side testing (no seeded jobs or applicants).
  usr_andy: { passcode: "4567", phone: "+61 400 555 104", legalName: "Andy Kang" },
};

export const DEMO_IDS = {
  northwind: "org_northwind",
  harbourline: "org_harbourline",
  kestrel: "org_kestrel",
  brightpath: "org_brightpath",
  atlas: "org_atlas",
  /** Empty employer org for clean testing — no jobs, applications or workforce seed. */
  hybe: "org_hybe",
  maya: "usr_maya",
  daniel: "usr_daniel",
  priya: "usr_priya",
  sam: "usr_sam",
  grace: "usr_grace",
  oliver: "usr_oliver",
  lena: "usr_lena",
  marcus: "usr_marcus",
  andy: "usr_andy",
  /** Demo Matchbase Admin Portal account. Not an employer membership. */
  portalAdmin: "usr_demo_portal",
  samCandidate: "cand_sam",
  flagshipJob: "job_flagship",
  cafeJob: "job_cafe",
} as const;

const SEED = 20261011;

/**
 * Adds the clickable admin-portal demo account to an existing demo file.
 * Leaves a password that was already set. Returns true when the state changed.
 */
export function ensureDemoPortalUser(state: DemoState): boolean {
  const existing = state.users.find((user) => user.id === DEMO_IDS.portalAdmin);
  if (existing) {
    let changed = false;
    if (existing.platformRole !== "portal_admin") {
      existing.platformRole = "portal_admin";
      changed = true;
    }
    if (existing.mustChangePassword) {
      existing.mustChangePassword = false;
      changed = true;
    }
    if (!state.credentials.some((cred) => cred.userId === existing.id)) {
      state.credentials.push({ userId: existing.id, passwordHash: hashPassword(DEMO_PASSWORD) });
      changed = true;
    }
    return changed;
  }
  if (state.users.some((user) => user.email.toLowerCase() === DEMO_PORTAL_EMAIL)) return false;
  state.users.push({
    id: DEMO_IDS.portalAdmin,
    name: "Matchbase Admin",
    email: DEMO_PORTAL_EMAIL,
    createdAt: new Date().toISOString(),
    isDemo: true,
    platformRole: "portal_admin",
  });
  state.credentials.push({ userId: DEMO_IDS.portalAdmin, passwordHash: hashPassword(DEMO_PASSWORD) });
  return true;
}

export function seedDemoState(now: Date = new Date()): DemoState {
  const rng = createRng(SEED);
  let counter = 0;
  const id = (prefix: string) => `${prefix}_${(++counter).toString(36).padStart(5, "0")}`;
  const daysAgo = (d: number, hours = 0) => new Date(now.getTime() - d * 86_400_000 - hours * 3_600_000).toISOString();
  const daysAhead = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  const dateOnly = (iso: string) => iso.slice(0, 10);

  // -------------------------------------------------------------------------
  // Organisations
  // -------------------------------------------------------------------------
  const orgSettings = (currency: string, timezone: string): Organisation["settings"] => ({
    defaultCurrency: currency,
    timezone,
    clarificationAutopilot: true,
    clarificationResponseDays: 4,
    clarificationMaxReminders: 2,
    pipelineStages: DEFAULT_PIPELINE,
  });
  const organisations: Organisation[] = [
    {
      id: DEMO_IDS.northwind,
      name: "Northwind Collective",
      slug: "northwind",
      industry: "Multi-sector (retail, hospitality, health, technology)",
      headquarters: "Sydney, Australia",
      planId: "business",
      createdAt: daysAgo(420),
      isDemo: true,
      settings: orgSettings("AUD", "Australia/Sydney"),
    },
    {
      id: DEMO_IDS.harbourline,
      name: "Harbourline Health",
      slug: "harbourline",
      industry: "Healthcare",
      headquarters: "Melbourne, Australia",
      planId: "growth",
      createdAt: daysAgo(300),
      isDemo: true,
      settings: orgSettings("AUD", "Australia/Melbourne"),
    },
    {
      id: DEMO_IDS.kestrel,
      name: "Kestrel Logistics",
      slug: "kestrel",
      industry: "Logistics",
      headquarters: "Perth, Australia",
      planId: "business",
      createdAt: daysAgo(250),
      isDemo: true,
      settings: orgSettings("AUD", "Australia/Perth"),
    },
    {
      id: DEMO_IDS.brightpath,
      name: "Brightpath Learning",
      slug: "brightpath",
      industry: "Education",
      headquarters: "Adelaide, Australia",
      planId: "growth",
      createdAt: daysAgo(190),
      isDemo: true,
      settings: orgSettings("AUD", "Australia/Adelaide"),
    },
    {
      id: DEMO_IDS.atlas,
      name: "Atlas Fieldworks",
      slug: "atlas",
      industry: "Manufacturing",
      headquarters: "Gold Coast, Australia",
      planId: "free",
      createdAt: daysAgo(60),
      isDemo: true,
      settings: orgSettings("AUD", "Australia/Brisbane"),
    },
    {
      id: DEMO_IDS.hybe,
      name: "Hybe Collective",
      slug: "hybe",
      industry: "Multi-sector",
      headquarters: "Sydney, Australia",
      planId: "business",
      createdAt: daysAgo(1),
      isDemo: true,
      settings: orgSettings("AUD", "Australia/Sydney"),
    },
  ];

  // -------------------------------------------------------------------------
  // Users & memberships
  // -------------------------------------------------------------------------
  const pw = hashPassword(DEMO_PASSWORD);
  const mkUser = (uid: string, name: string, email: string, extra: Partial<User> = {}): User => ({
    id: uid,
    name,
    email,
    createdAt: daysAgo(400),
    isDemo: true,
    ...extra,
  });
  const users: User[] = [
    mkUser(DEMO_IDS.maya, "Maya Chen", "maya@northwind.demo"),
    mkUser(DEMO_IDS.daniel, "Daniel Okafor", "daniel@northwind.demo"),
    mkUser(DEMO_IDS.priya, "Priya Raman", "priya@northwind.demo"),
    mkUser(DEMO_IDS.sam, "Jonah Kim", "jonah.kim@example.demo", { candidateId: DEMO_IDS.samCandidate }),
    mkUser(DEMO_IDS.grace, "Grace Nakamura", "grace@harbourline.demo"),
    mkUser(DEMO_IDS.oliver, "Oliver Hughes", "oliver@kestrel.demo"),
    mkUser(DEMO_IDS.lena, "Lena Moreau", "lena@brightpath.demo"),
    mkUser(DEMO_IDS.marcus, "Marcus Reyes", "marcus@atlas.demo"),
    mkUser(DEMO_IDS.andy, "Andy Kang", "andy@hybe.demo"),
    mkUser(DEMO_IDS.portalAdmin, "Matchbase Admin", DEMO_PORTAL_EMAIL, { platformRole: "portal_admin" }),
  ];
  const credentials = users.map((u) => ({ userId: u.id, passwordHash: pw }));

  const member = (orgId: string, userId: string, role: OrgMember["role"], title: string, assignedJobIds: string[] = [], joinedDaysAgo = 380): OrgMember => ({
    id: id("mem"),
    orgId,
    userId,
    role,
    title,
    assignedJobIds,
    joinedAt: daysAgo(joinedDaysAgo),
  });
  const members: OrgMember[] = [
    member(DEMO_IDS.northwind, DEMO_IDS.maya, "owner", "Head of Talent"),
    member(DEMO_IDS.northwind, DEMO_IDS.daniel, "recruiter", "Senior Recruiter"),
    member(DEMO_IDS.northwind, DEMO_IDS.priya, "hiring_manager", "Store Manager, Pitt Street", [DEMO_IDS.flagshipJob, DEMO_IDS.cafeJob]),
    member(DEMO_IDS.harbourline, DEMO_IDS.maya, "admin", "Talent Partner (shared services)"),
    member(DEMO_IDS.harbourline, DEMO_IDS.grace, "owner", "People & Culture Director"),
    member(DEMO_IDS.kestrel, DEMO_IDS.oliver, "owner", "Operations Director"),
    member(DEMO_IDS.brightpath, DEMO_IDS.lena, "owner", "Centre Director"),
    member(DEMO_IDS.atlas, DEMO_IDS.marcus, "owner", "Plant Manager"),
    // Fresh owner account: Hybe has no jobs or applications in this seed.
    member(DEMO_IDS.hybe, DEMO_IDS.andy, "owner", "Founder", [], 1),
  ];

  // -------------------------------------------------------------------------
  // Jobs
  // -------------------------------------------------------------------------
  interface JobDef {
    id?: string;
    orgId: string;
    title: string;
    department: string;
    industry: string;
    cityKey: keyof typeof CITIES;
    suburb?: string;
    employmentTypes: EmploymentType[];
    arrangement: WorkArrangement;
    salary: { min: number; max: number; period: PayPeriod };
    hours: [number, number];
    positions: number;
    description: string;
    responsibilities: string[];
    reqs: (jobId: string, center: { lat: number; lng: number; label: string }, startBy: string) => Omit<Requirement, "id" | "order">[];
    applications: number;
    createdDaysAgo: number;
    status?: Job["status"];
  }

  const r = (label: string, kind: "essential" | "preferred", attribute: AttributeKey, spec: RequirementSpec, weight = 0, rationale?: string): Omit<Requirement, "id" | "order"> => ({
    label,
    kind,
    attribute,
    spec,
    weight,
    rationale,
  });

  const workRights = (country: string) => r(`Right to work in ${country}`, "essential", "work_rights", { type: "yes_no", expected: true }, 0, "Required by law for all employees.");
  const slot = (day: Weekday, s: number, e: number): AvailabilitySlot => ({ day, start: hm(s), end: hm(e) });

  const jobDefs: JobDef[] = [
    {
      id: DEMO_IDS.flagshipJob,
      orgId: DEMO_IDS.northwind,
      title: "Retail Team Member — Pitt Street Flagship",
      department: "Retail Operations",
      industry: "Retail",
      cityKey: "sydney",
      suburb: "Sydney CBD",
      employmentTypes: ["part_time"],
      arrangement: "onsite",
      salary: { min: 28, max: 32, period: "hour" },
      hours: [15, 30],
      positions: 7,
      description:
        "Join the team at our busiest flagship store. You'll help customers find what they need, keep the floor looking great, and work as part of a friendly, high-energy crew across weekday and weekend shifts.",
      responsibilities: ["Welcome and assist customers", "Process sales and returns accurately", "Maintain visual merchandising standards", "Receive deliveries and replenish stock"],
      reqs: (_jid, center, startBy) => [
        workRights("Australia"),
        r("Saturday availability until 8 PM", "essential", "availability", { type: "time_range", slot: slot("sat", 12, 20) }, 0, "Saturday afternoon and evening is our busiest trading period."),
        r("Retail or customer service experience", "preferred", "years_experience", { type: "numeric", min: 1, unit: "years" }, 25),
        r(
          "Retail skills",
          "preferred",
          "skills",
          {
            type: "multi_choice",
            options: ["Customer service", "Cash handling", "Visual merchandising", "Stock control", "POS systems"],
            accepted: ["Customer service", "Cash handling", "Visual merchandising", "Stock control"],
            minMatches: 2,
          },
          20,
        ),
        r(
          "Preferred roster shifts",
          "preferred",
          "availability",
          { type: "weekly_availability", slots: [slot("mon", 8, 12), slot("thu", 17, 21), slot("fri", 17, 21), slot("sun", 12, 18), slot("wed", 12, 17)], minSlots: 5 },
          20,
        ),
        r("Pay expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 28, max: 32, currency: "AUD", period: "hour" }, 15),
        r("Within 15 km of Pitt Street", "preferred", "location", { type: "location_radius", center, radiusKm: 15 }, 10),
        r("Can start within three weeks", "preferred", "start_date", { type: "date", latest: startBy }, 10),
      ],
      applications: 2400,
      createdDaysAgo: 24,
    },
    {
      id: DEMO_IDS.cafeJob,
      orgId: DEMO_IDS.northwind,
      title: "Café Shift Supervisor — Northwind Kitchen",
      department: "Hospitality",
      industry: "Hospitality",
      cityKey: "sydney",
      suburb: "Surry Hills",
      employmentTypes: ["casual"],
      arrangement: "onsite",
      salary: { min: 31, max: 36, period: "hour" },
      hours: [20, 35],
      positions: 3,
      description: "Lead café shifts at our Surry Hills kitchen: run the floor, coach baristas and keep service fast and friendly.",
      responsibilities: ["Run opening and closing shifts", "Coach and roster café staff", "Maintain food safety standards", "Handle cash-up and reporting"],
      reqs: (_jid, center, startBy) => [
        workRights("Australia"),
        r(
          "Responsible Service of Alcohol (RSA)",
          "essential",
          "qualifications",
          { type: "qualification", names: ["RSA"], mustBeCurrent: true, requireEvidence: false },
          0,
          "Required by liquor licensing law for serving alcohol.",
        ),
        r("Weekend morning availability", "essential", "availability", { type: "weekly_availability", slots: [slot("sat", 7, 13), slot("sun", 7, 13)], minSlots: 1 }),
        r("Hospitality experience", "preferred", "years_experience", { type: "numeric", min: 2, unit: "years" }, 30),
        r("Food Safety Supervisor certificate", "preferred", "qualifications", { type: "qualification", names: ["Food Safety Supervisor"], mustBeCurrent: true, requireEvidence: false }, 20),
        r(
          "Café skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: ["Barista", "Rostering", "Cash handling", "Team leadership", "Food handling"], accepted: ["Barista", "Rostering", "Team leadership"], minMatches: 2 },
          25,
        ),
        r("Pay expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 31, max: 36, currency: "AUD", period: "hour" }, 15),
        r("Within 12 km", "preferred", "location", { type: "location_radius", center, radiusKm: 12 }, 10),
        r("Start within three weeks", "preferred", "start_date", { type: "date", latest: startBy }, 0),
      ],
      applications: 120,
      createdDaysAgo: 18,
    },
    {
      orgId: DEMO_IDS.northwind,
      title: "Registered Nurse — Community Clinic",
      department: "Northwind Health",
      industry: "Healthcare",
      cityKey: "melbourne",
      suburb: "Richmond",
      employmentTypes: ["full_time"],
      arrangement: "onsite",
      salary: { min: 42, max: 52, period: "hour" },
      hours: [38, 38],
      positions: 2,
      description: "Provide high-quality nursing care in a community clinic setting, working with GPs and allied health professionals.",
      responsibilities: ["Clinical assessments and care planning", "Medication administration", "Patient education", "Accurate clinical documentation"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r(
          "Current AHPRA registration (RN)",
          "essential",
          "qualifications",
          { type: "qualification", names: ["AHPRA Registration"], mustBeCurrent: true, requireEvidence: true },
          0,
          "Registration is a legal requirement to practise as a nurse.",
        ),
        r("Clinical experience", "preferred", "years_experience", { type: "numeric", min: 3, unit: "years" }, 35),
        r(
          "Clinical skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Healthcare, accepted: ["Patient care", "Medication administration", "Clinical documentation", "Wound care"], minMatches: 3 },
          30,
        ),
        r("Pay expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 42, max: 52, currency: "AUD", period: "hour" }, 20),
        r("Within 20 km", "preferred", "location", { type: "location_radius", center, radiusKm: 20 }, 15),
      ],
      applications: 64,
      createdDaysAgo: 30,
    },
    {
      orgId: DEMO_IDS.northwind,
      title: "Senior Frontend Engineer",
      department: "Northwind Digital",
      industry: "Technology",
      cityKey: "sydney",
      suburb: "Sydney CBD",
      employmentTypes: ["full_time"],
      arrangement: "hybrid",
      salary: { min: 150000, max: 185000, period: "year" },
      hours: [38, 40],
      positions: 1,
      description: "Build the customer and staff experiences that power our stores, kitchens and clinics. You'll own accessible, performant React interfaces.",
      responsibilities: ["Lead frontend architecture decisions", "Ship accessible, well-tested UI", "Mentor engineers", "Partner with design and product"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Professional engineering experience", "preferred", "years_experience", { type: "numeric", min: 5, unit: "years" }, 30),
        r(
          "Frontend skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Technology, accepted: ["React", "TypeScript", "Accessibility", "Testing", "Design systems"], minMatches: 4 },
          35,
        ),
        r("Salary expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 150000, max: 185000, currency: "AUD", period: "year" }, 20),
        r("Within commuting distance for hybrid days", "preferred", "location", { type: "location_radius", center, radiusKm: 35 }, 15),
      ],
      applications: 96,
      createdDaysAgo: 40,
    },
    {
      orgId: DEMO_IDS.northwind,
      title: "Office Administrator",
      department: "Corporate Services",
      industry: "Administration",
      cityKey: "melbourne",
      suburb: "Melbourne CBD",
      employmentTypes: ["full_time"],
      arrangement: "hybrid",
      salary: { min: 68000, max: 78000, period: "year" },
      hours: [38, 38],
      positions: 1,
      description: "Keep our Melbourne office running smoothly — scheduling, records, supplier coordination and front-desk support.",
      responsibilities: ["Manage calendars and bookings", "Maintain records", "Coordinate suppliers", "Support reception"],
      reqs: (_jid, center, startBy) => [
        workRights("Australia"),
        r("Weekday office hours", "essential", "availability", { type: "weekly_availability", slots: (["mon", "tue", "wed", "thu", "fri"] as Weekday[]).map((d) => slot(d, 9, 17)), minSlots: 4 }),
        r("Administration experience", "preferred", "years_experience", { type: "numeric", min: 2, unit: "years" }, 30),
        r(
          "Admin skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Administration, accepted: ["Microsoft Excel", "Scheduling", "Records management"], minMatches: 2 },
          30,
        ),
        r("Salary expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 68000, max: 78000, currency: "AUD", period: "year" }, 20),
        r("Within 25 km", "preferred", "location", { type: "location_radius", center, radiusKm: 25 }, 10),
        r("Start within three weeks", "preferred", "start_date", { type: "date", latest: startBy }, 10),
      ],
      applications: 88,
      createdDaysAgo: 15,
    },
    {
      orgId: DEMO_IDS.northwind,
      title: "Store Manager — Chadstone",
      department: "Retail Operations",
      industry: "Retail",
      cityKey: "melbourne",
      suburb: "Chadstone",
      employmentTypes: ["full_time"],
      arrangement: "onsite",
      salary: { min: 75000, max: 88000, period: "year" },
      hours: [38, 40],
      positions: 1,
      description: "Lead a team of 25 at our Chadstone store, owning sales performance, rostering and customer experience.",
      responsibilities: ["Lead and develop the store team", "Own store P&L", "Roster to demand", "Deliver excellent customer experience"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Retail leadership experience", "preferred", "years_experience", { type: "numeric", min: 4, unit: "years" }, 35),
        r(
          "Leadership skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Retail, accepted: ["Team leadership", "Stock control", "Visual merchandising"], minMatches: 2 },
          30,
        ),
        r("Salary expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 75000, max: 88000, currency: "AUD", period: "year" }, 20),
        r("Within 30 km", "preferred", "location", { type: "location_radius", center, radiusKm: 30 }, 15),
      ],
      applications: 52,
      createdDaysAgo: 12,
    },
    {
      orgId: DEMO_IDS.northwind,
      title: "Customer Support Specialist",
      department: "Northwind Digital",
      industry: "Technology",
      cityKey: "brisbane",
      suburb: "Brisbane CBD",
      employmentTypes: ["full_time"],
      arrangement: "remote",
      salary: { min: 62000, max: 72000, period: "year" },
      hours: [38, 38],
      positions: 2,
      description: "Help customers and store teams resolve issues with our ordering and rostering tools, by chat, email and phone.",
      responsibilities: ["Resolve support tickets", "Write help articles", "Escalate bugs with clear reproduction steps"],
      reqs: () => [
        workRights("Australia"),
        r("Support experience", "preferred", "years_experience", { type: "numeric", min: 1, unit: "years" }, 30),
        r("Support tools", "preferred", "skills", { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Technology, accepted: ["Zendesk", "Technical writing", "SQL"], minMatches: 1 }, 40),
        r("Salary expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 62000, max: 72000, currency: "AUD", period: "year" }, 30),
      ],
      applications: 110,
      createdDaysAgo: 9,
    },
    {
      orgId: DEMO_IDS.harbourline,
      title: "Aged Care Assistant",
      department: "Residential Care",
      industry: "Healthcare",
      cityKey: "melbourne",
      suburb: "Box Hill",
      employmentTypes: ["casual"],
      arrangement: "onsite",
      salary: { min: 32, max: 37, period: "hour" },
      hours: [16, 32],
      positions: 6,
      description: "Support residents with daily living in a warm, person-centred aged care home.",
      responsibilities: ["Personal care", "Mobility support", "Accurate care notes", "Engage residents in activities"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Certificate III in Individual Support", "essential", "qualifications", {
          type: "qualification",
          names: ["Certificate III in Individual Support"],
          mustBeCurrent: false,
          requireEvidence: false,
        }),
        r("National police check", "essential", "documents", { type: "document", documentType: "Police check" }, 0, "Required under aged care legislation."),
        r("Care experience", "preferred", "years_experience", { type: "numeric", min: 1, unit: "years" }, 30),
        r(
          "Care skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Healthcare, accepted: ["Manual handling", "Dementia care", "Infection control"], minMatches: 2 },
          30,
        ),
        r("Within 20 km", "preferred", "location", { type: "location_radius", center, radiusKm: 20 }, 20),
        r("Pay expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 32, max: 37, currency: "AUD", period: "hour" }, 20),
      ],
      applications: 92,
      createdDaysAgo: 20,
    },
    {
      orgId: DEMO_IDS.harbourline,
      title: "Medical Receptionist",
      department: "Clinics",
      industry: "Healthcare",
      cityKey: "melbourne",
      suburb: "Fitzroy",
      employmentTypes: ["part_time"],
      arrangement: "onsite",
      salary: { min: 30, max: 34, period: "hour" },
      hours: [20, 30],
      positions: 1,
      description: "Be the friendly first point of contact for patients at our Fitzroy clinic.",
      responsibilities: ["Greet patients", "Manage appointments", "Process payments", "Maintain records"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Reception or customer service experience", "preferred", "years_experience", { type: "numeric", min: 1, unit: "years" }, 40),
        r(
          "Front-desk skills",
          "preferred",
          "skills",
          {
            type: "multi_choice",
            options: [...SKILLS_BY_INDUSTRY.Administration, "Medical terminology"],
            accepted: ["Reception", "Customer service", "Scheduling", "Medical terminology"],
            minMatches: 2,
          },
          40,
        ),
        r("Within 20 km", "preferred", "location", { type: "location_radius", center, radiusKm: 20 }, 20),
      ],
      applications: 58,
      createdDaysAgo: 7,
    },
    {
      orgId: DEMO_IDS.kestrel,
      title: "Warehouse Operative — Night Shift",
      department: "Fulfilment",
      industry: "Logistics",
      cityKey: "perth",
      suburb: "Welshpool",
      employmentTypes: ["full_time"],
      arrangement: "onsite",
      salary: { min: 28, max: 32, period: "hour" },
      hours: [36, 40],
      positions: 8,
      description: "Pick, pack and dispatch orders on our night shift at Welshpool.",
      responsibilities: ["Pick and pack accurately", "Load and unload vehicles", "Follow safe manual handling"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Night shift availability (Mon–Thu)", "essential", "availability", {
          type: "weekly_availability",
          slots: (["mon", "tue", "wed", "thu"] as Weekday[]).map((d) => slot(d, 18, 24)),
          minSlots: 3,
        }),
        r("Counterbalance forklift licence", "preferred", "qualifications", { type: "qualification", names: ["Forklift Licence"], mustBeCurrent: true, requireEvidence: false }, 30),
        r("Warehouse skills", "preferred", "skills", { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Logistics, accepted: ["Pick and pack", "RF scanning", "Manual handling"], minMatches: 2 }, 30),
        r("Within 20 km", "preferred", "location", { type: "location_radius", center, radiusKm: 20 }, 20),
        r("Pay expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 28, max: 32, currency: "AUD", period: "hour" }, 20),
      ],
      applications: 140,
      createdDaysAgo: 14,
    },
    {
      orgId: DEMO_IDS.kestrel,
      title: "Delivery Driver",
      department: "Last Mile",
      industry: "Logistics",
      cityKey: "perth",
      suburb: "Malaga",
      employmentTypes: ["contract"],
      arrangement: "onsite",
      salary: { min: 30, max: 35, period: "hour" },
      hours: [30, 45],
      positions: 4,
      description: "Deliver parcels across greater Perth in a company van.",
      responsibilities: ["Plan and complete delivery routes", "Provide proof of delivery", "Vehicle checks"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Full driving licence", "essential", "drivers_licence", { type: "yes_no", expected: true }, 0, "You'll be driving a company van."),
        r("Driving experience", "preferred", "years_experience", { type: "numeric", min: 2, unit: "years" }, 40),
        r("Route skills", "preferred", "skills", { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Logistics, accepted: ["Route planning", "Safe driving"], minMatches: 1 }, 30),
        r("Within 25 km", "preferred", "location", { type: "location_radius", center, radiusKm: 25 }, 30),
      ],
      applications: 76,
      createdDaysAgo: 5,
    },
    {
      orgId: DEMO_IDS.brightpath,
      title: "Early Childhood Educator",
      department: "Centres",
      industry: "Education",
      cityKey: "adelaide",
      suburb: "Mawson Lakes",
      employmentTypes: ["full_time"],
      arrangement: "onsite",
      salary: { min: 32, max: 38, period: "hour" },
      hours: [35, 40],
      positions: 3,
      description: "Plan and deliver play-based learning for preschool children.",
      responsibilities: ["Plan learning experiences", "Document child development", "Partner with families"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Working with Children Check", "essential", "documents", { type: "document", documentType: "Working with Children Check" }, 0, "Required for working with children."),
        r("Early childhood qualification", "preferred", "qualifications", { type: "qualification", names: ["Certificate III in Early Childhood Education"], mustBeCurrent: false, requireEvidence: false }, 35),
        r("Education experience", "preferred", "years_experience", { type: "numeric", min: 2, unit: "years" }, 30),
        r("Within 20 km", "preferred", "location", { type: "location_radius", center, radiusKm: 20 }, 15),
        r("Pay expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 32, max: 38, currency: "AUD", period: "hour" }, 20),
      ],
      applications: 70,
      createdDaysAgo: 22,
    },
    {
      orgId: DEMO_IDS.brightpath,
      title: "Learning Support Coordinator",
      department: "Programs",
      industry: "Education",
      cityKey: "adelaide",
      suburb: "Adelaide CBD",
      employmentTypes: ["part_time"],
      arrangement: "hybrid",
      salary: { min: 72000, max: 82000, period: "year" },
      hours: [24, 30],
      positions: 1,
      description: "Coordinate learning support plans across our centres.",
      responsibilities: ["Coordinate individual learning plans", "Train educators", "Liaise with families and specialists"],
      reqs: () => [
        workRights("Australia"),
        r("Inclusive education experience", "preferred", "years_experience", { type: "numeric", min: 3, unit: "years" }, 40),
        r(
          "Support skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Education, accepted: ["Inclusive education", "Behaviour support", "Parent communication"], minMatches: 2 },
          40,
        ),
        r("Salary expectation within range", "preferred", "salary_expectation", { type: "salary_range", min: 72000, max: 82000, currency: "AUD", period: "year" }, 20),
      ],
      applications: 34,
      createdDaysAgo: 3,
    },
    {
      orgId: DEMO_IDS.atlas,
      title: "Production Technician",
      department: "Assembly",
      industry: "Manufacturing",
      cityKey: "goldcoast",
      suburb: "Yatala",
      employmentTypes: ["full_time"],
      arrangement: "onsite",
      salary: { min: 30, max: 36, period: "hour" },
      hours: [40, 40],
      positions: 5,
      description: "Operate and maintain assembly line equipment on rotating day shifts.",
      responsibilities: ["Operate assembly equipment", "Perform quality checks", "Follow safety procedures"],
      reqs: (_jid, center) => [
        workRights("Australia"),
        r("Manufacturing experience", "preferred", "years_experience", { type: "numeric", min: 1, unit: "years" }, 35),
        r(
          "Technical skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Manufacturing, accepted: ["Machine operation", "Safety compliance", "Quality inspection"], minMatches: 2 },
          35,
        ),
        r("Within 30 km", "preferred", "location", { type: "location_radius", center, radiusKm: 30 }, 30),
      ],
      applications: 48,
      createdDaysAgo: 10,
      status: "open",
    },
    {
      orgId: DEMO_IDS.atlas,
      title: "Quality Assurance Inspector",
      department: "Quality",
      industry: "Manufacturing",
      cityKey: "goldcoast",
      suburb: "Yatala",
      employmentTypes: ["full_time"],
      arrangement: "onsite",
      salary: { min: 34, max: 42, period: "hour" },
      hours: [40, 40],
      positions: 1,
      description: "Inspect components against specifications and drive root-cause fixes.",
      responsibilities: ["Inspect parts", "Record measurements", "Lead root cause investigations"],
      reqs: () => [
        workRights("Australia"),
        r("QA experience", "preferred", "years_experience", { type: "numeric", min: 2, unit: "years" }, 50),
        r(
          "QA skills",
          "preferred",
          "skills",
          { type: "multi_choice", options: SKILLS_BY_INDUSTRY.Manufacturing, accepted: ["Quality inspection", "Calipers", "Root cause analysis", "Blueprint reading"], minMatches: 2 },
          50,
        ),
      ],
      applications: 26,
      createdDaysAgo: 2,
      status: "draft",
    },
  ];

  const jobs: Job[] = jobDefs.map((def, idx) => {
    const jobId = def.id ?? `job_${String(idx + 1).padStart(2, "0")}`;
    const city = CITIES[def.cityKey];
    const sub = city.suburbs.find((s) => s.label === def.suburb) ?? city.suburbs[0];
    const locality = findLocalityBySuburb(sub.label, city.city);
    const center = locality
      ? { lat: locality.lat, lng: locality.lng, label: localityLabel(locality) }
      : { lat: sub.lat, lng: sub.lng, label: sub.label };
    const startBy = dateOnly(daysAhead(21));
    const requirements: Requirement[] = def.reqs(jobId, center, startBy).map((req, i) => ({ ...req, id: `${jobId}-r${i + 1}`, order: i }));
    const job: Job = {
      id: jobId,
      orgId: def.orgId,
      slug: `${slugify(def.title)}-${jobId.slice(-4)}`,
      title: def.title,
      department: def.department,
      industry: def.industry,
      employmentTypes: def.employmentTypes,
      positions: def.positions,
      description: def.description,
      responsibilities: def.responsibilities,
      location: { ...center, city: city.city, country: city.country },
      arrangement: def.arrangement,
      salary: { ...def.salary, currency: city.currency },
      weeklyHours: { min: def.hours[0], max: def.hours[1] },
      startDate: startBy,
      deadline: dateOnly(daysAhead(14 + (idx % 5) * 3)),
      hiringManagerId: def.orgId === DEMO_IDS.northwind && idx < 2 ? DEMO_IDS.priya : undefined,
      reference: `${def.department.slice(0, 3).toUpperCase()}-${2400 + idx}`,
      status: def.status ?? "open",
      requirements,
      requirementsVersion: 1,
      questions: [],
      marketplaceVisible: def.status !== "draft",
      createdAt: daysAgo(def.createdDaysAgo),
      updatedAt: daysAgo(Math.max(0, def.createdDaysAgo - 2)),
      publishedAt: def.status === "draft" ? undefined : daysAgo(def.createdDaysAgo - 1),
    };
    job.questions = buildDefaultQuestions(job);
    return job;
  });

  // Flagship: conditional Saturday question demonstrating form logic.
  const flagship = jobs.find((j) => j.id === DEMO_IDS.flagshipJob)!;
  const satQ = { id: `${flagship.id}-sat`, label: "Are you available on Saturdays?", type: "yes_no" as const, required: true, day: "sat" as const, order: 1 };
  const satHours = {
    id: `${flagship.id}-sat-hours`,
    label: "What hours are you available on Saturdays?",
    help: "Leave the finish time blank if you're not sure.",
    type: "time_range" as const,
    required: true,
    showIf: { questionId: satQ.id, equals: true },
    day: "sat" as const,
    order: 2,
  };
  flagship.questions = [flagship.questions[0], satQ, satHours, ...flagship.questions.slice(1)].map((q, i) => ({ ...q, order: i }));

  // -------------------------------------------------------------------------
  // Candidates
  // -------------------------------------------------------------------------
  const candidates: Candidate[] = [];
  const cityWeights: [keyof typeof CITIES, number][] = [
    ["sydney", 34],
    ["melbourne", 26],
    ["brisbane", 6],
    ["perth", 14],
    ["adelaide", 11],
    ["goldcoast", 9],
  ];
  const industryByCity: Record<string, [string, number][]> = {
    sydney: [
      ["Retail", 35],
      ["Hospitality", 25],
      ["Technology", 20],
      ["Administration", 10],
      ["Healthcare", 10],
    ],
    melbourne: [
      ["Healthcare", 35],
      ["Retail", 20],
      ["Administration", 20],
      ["Hospitality", 10],
      ["Technology", 15],
    ],
    brisbane: [
      ["Technology", 50],
      ["Retail", 25],
      ["Administration", 25],
    ],
    perth: [
      ["Logistics", 80],
      ["Retail", 20],
    ],
    adelaide: [
      ["Education", 85],
      ["Administration", 15],
    ],
    goldcoast: [
      ["Manufacturing", 85],
      ["Logistics", 15],
    ],
  };

  for (let i = 0; i < 420; i++) {
    const cityKey = rng.weighted(cityWeights);
    const industry = rng.weighted(industryByCity[cityKey]);
    candidates.push(makeCandidate(rng, id("cand"), CITIES[cityKey], industry, { now, daysAgo, daysAhead, dateOnly }, false));
  }

  const sam = makeSam({ now, daysAgo, daysAhead, dateOnly });
  candidates.push(sam);

  // -------------------------------------------------------------------------
  // Applications
  // -------------------------------------------------------------------------
  const applications: Application[] = [];
  const clarifications: ClarificationRequest[] = [];
  const interviews: Interview[] = [];
  const notifications: Notification[] = [];
  const recruitersByOrg: Record<string, string[]> = {
    [DEMO_IDS.northwind]: [DEMO_IDS.daniel, DEMO_IDS.maya],
    [DEMO_IDS.harbourline]: [DEMO_IDS.grace],
    [DEMO_IDS.kestrel]: [DEMO_IDS.oliver],
    [DEMO_IDS.brightpath]: [DEMO_IDS.lena],
    [DEMO_IDS.atlas]: [DEMO_IDS.marcus],
  };
  const sourceWeights: [ApplicationSource, number][] = [
    ["seek", 34],
    ["indeed", 24],
    ["hosted_form", 12],
    ["website", 10],
    ["linkedin", 8],
    ["referral", 5],
    ["qr_code", 4],
    ["csv_import", 3],
  ];

  for (const job of jobs) {
    const def = jobDefs[jobs.indexOf(job)];
    const city = CITIES[def.cityKey];
    const localPool = candidates.filter((c) => c.location.city === city.city && !c.applicantOnly && c.id !== sam.id);
    const target = def.applications;
    const fromPool = rng.sample(localPool, Math.min(localPool.length, job.id === DEMO_IDS.flagshipJob ? 150 : Math.round(target * 0.75)));
    const applicants: Candidate[] = [...fromPool];
    while (applicants.length < target) {
      const extra = makeCandidate(rng, id("cand"), city, def.industry, { now, daysAgo, daysAhead, dateOnly }, true);
      candidates.push(extra);
      applicants.push(extra);
    }
    const ageDays = Math.max(1, def.createdDaysAgo - 1);
    for (const cand of applicants) {
      // Volume skews towards the first days after publishing.
      const appliedDaysAgo = Math.max(0, ageDays - Math.floor(Math.pow(rng.next(), 1.8) * ageDays));
      const appliedAt = daysAgo(appliedDaysAgo, rng.int(0, 20));
      applications.push(buildApplication(rng, id("app"), job, cand, appliedAt, rng.weighted(sourceWeights)));
    }
  }

  // Jonah's applications: flagship (open-ended Saturday) and café (shortlisted).
  const samFacts = profileToFacts(sam);
  const samFlagship: Application = {
    id: "app_sam_flagship",
    orgId: DEMO_IDS.northwind,
    jobId: DEMO_IDS.flagshipJob,
    candidateId: sam.id,
    source: "seek",
    stage: "screening",
    stageHistory: [
      { from: null, to: "applied", at: daysAgo(2, 5), by: "system" },
      { from: "applied", to: "screening", at: daysAgo(2, 4), by: "system", note: "Automatically screened" },
    ],
    facts: samFacts,
    answers: {},
    documents: [
      {
        id: "doc_sam_resume",
        kind: "resume",
        fileName: "Jonah-Kim-Resume.pdf",
        mimeType: "application/pdf",
        sizeBytes: 182_000,
        uploadedAt: daysAgo(2, 5),
        storageKey: "demo/resumes/sam-rivera.pdf",
      },
    ],
    notes: [],
    markedForReview: false,
    appliedAt: daysAgo(2, 5),
    updatedAt: daysAgo(2, 4),
  };
  const samCafe: Application = {
    ...samFlagship,
    id: "app_sam_cafe",
    jobId: DEMO_IDS.cafeJob,
    source: "hosted_form",
    stage: "shortlisted",
    stageHistory: [
      { from: null, to: "applied", at: daysAgo(9), by: "system" },
      { from: "applied", to: "screening", at: daysAgo(9), by: "system", note: "Automatically screened" },
      { from: "screening", to: "ready_for_review", at: daysAgo(8), by: "system", note: "Meets essential requirements" },
      { from: "ready_for_review", to: "shortlisted", at: daysAgo(6), by: DEMO_IDS.daniel },
    ],
    notes: [{ id: "note_sam_1", authorId: DEMO_IDS.daniel, body: "Strong barista background and great availability on weekend mornings. Worth a call.", at: daysAgo(6) }],
    appliedAt: daysAgo(9),
    updatedAt: daysAgo(6),
    firstReviewedAt: daysAgo(6),
  };
  applications.push(samFlagship, samCafe);

  // -------------------------------------------------------------------------
  // Pipeline stages derived from matching, with human decisions recorded.
  // -------------------------------------------------------------------------
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  for (const app of applications) {
    if (app.candidateId === sam.id) continue;
    const job = jobById.get(app.jobId)!;
    const opts = { now, jobCountry: job.location.country, hoursPerWeek: job.weeklyHours ? (job.weeklyHours.min + job.weeklyHours.max) / 2 : 38 };
    let result = evaluateApplication({ applicationId: app.id, jobId: job.id, requirementsVersion: 1, requirements: job.requirements, facts: app.facts }, opts);
    const recruiter = rng.pick(recruitersByOrg[job.orgId]);
    const history: StageChange[] = [
      { from: null, to: "applied", at: app.appliedAt, by: "system" },
      { from: "applied", to: "screening", at: plusHours(app.appliedAt, 0.1), by: "system", note: "Automatically screened" },
    ];
    let stage: PipelineStage = "screening";
    const appAgeDays = (now.getTime() - new Date(app.appliedAt).getTime()) / 86_400_000;
    const reviewed = appAgeDays > 1 && rng.chance(job.id === DEMO_IDS.flagshipJob ? 0.35 : 0.7);

    if (result.essential === "insufficient_info" && job.status === "open" && rng.chance(0.55)) {
      // Autopilot asked for the missing details.
      const asked = result.missing.slice(0, 2);
      const createdAt = plusHours(app.appliedAt, 0.2);
      history.push({ from: "screening", to: "clarification", at: createdAt, by: "system", note: `Autopilot requested ${asked.length} detail(s)` });
      stage = "clarification";
      const answered = appAgeDays > 2 && rng.chance(0.55);
      for (const m of asked) {
        const req = job.requirements.find((x) => x.id === m.requirementId);
        const clar: ClarificationRequest = {
          id: id("clr"),
          orgId: job.orgId,
          jobId: job.id,
          applicationId: app.id,
          candidateId: app.candidateId,
          requirementId: m.requirementId,
          attribute: m.attribute,
          question: m.question,
          reason: m.reason,
          answerType: m.answerType,
          options: m.options,
          slot: m.slot,
          status: answered ? "answered" : appAgeDays > 6 ? "expired" : "pending",
          createdBy: "autopilot",
          createdAt,
          dueAt: plusHours(createdAt, 24 * 4),
          remindersSent: appAgeDays > 3 ? 1 : 0,
        };
        if (answered) {
          const value: boolean | number | string =
            m.answerType === "yes_no"
              ? rng.chance(0.78)
              : m.answerType === "number"
                ? rng.int(0, 6)
                : m.answerType === "money"
                  ? req?.spec.type === "salary_range"
                    ? round2(req.spec.min + (req.spec.max - req.spec.min) * rng.float(0.2, 1.3))
                    : 30
                  : m.answerType === "date"
                    ? dateOnly(daysAhead(rng.int(3, 30)))
                    : (m.options?.[0] ?? "Yes");
          app.facts = applyClarificationAnswer(app.facts, m, req, value, new Date(plusHours(createdAt, rng.int(2, 40))));
          clar.response = { value, answeredAt: plusHours(createdAt, rng.int(2, 40)) };
        }
        clarifications.push(clar);
      }
      if (answered) {
        const before = result.essential;
        result = evaluateApplication({ applicationId: app.id, jobId: job.id, requirementsVersion: 1, requirements: job.requirements, facts: app.facts }, opts);
        for (const c of clarifications.filter((x) => x.applicationId === app.id)) c.outcomeChange = { before, after: result.essential };
        if (result.essential === "meets") {
          history.push({ from: "clarification", to: "ready_for_review", at: plusHours(app.appliedAt, 30), by: "system", note: "Clarification answered — meets essentials" });
          stage = "ready_for_review";
        }
      }
    } else if (result.essential === "meets" || result.essential === "needs_review") {
      history.push({
        from: "screening",
        to: "ready_for_review",
        at: plusHours(app.appliedAt, 0.2),
        by: "system",
        note: result.essential === "meets" ? "Meets essential requirements" : "Needs human review",
      });
      stage = "ready_for_review";
    }

    if (reviewed) {
      const reviewAt = plusHours(app.appliedAt, rng.int(6, 60));
      app.firstReviewedAt = reviewAt;
      app.assignedRecruiterId = recruiter;
      if (result.essential === "does_not_meet" && rng.chance(0.6)) {
        history.push({ from: stage, to: "closed", at: reviewAt, by: recruiter, note: "Reviewed by recruiter: essential requirement not met" });
        stage = "closed";
      } else if (stage === "ready_for_review" && result.essential === "meets") {
        const score = result.preferenceScore ?? 60;
        const progress = rng.weighted<PipelineStage>([
          ["ready_for_review", 30],
          ["shortlisted", score > 65 ? 30 : 10],
          ["interview", score > 70 ? 16 : 4],
          ["offer", score > 78 ? 4 : 0.5],
          ["hired", score > 80 && appAgeDays > 10 ? 3 : 0],
          ["closed", 8],
        ]);
        const path: PipelineStage[] = ["shortlisted", "interview", "offer", "hired"];
        if (progress === "closed") {
          history.push({ from: stage, to: "closed", at: reviewAt, by: recruiter, note: "Not progressing — stronger alignment elsewhere in pool" });
          stage = "closed";
        } else if (progress !== "ready_for_review") {
          let t = reviewAt;
          for (const step of path) {
            history.push({ from: stage, to: step, at: t, by: recruiter });
            stage = step;
            t = plusHours(t, rng.int(24, 96));
            if (step === progress) break;
          }
        }
      }
    }

    if (job.status === "draft") {
      app.stage = "applied";
      app.stageHistory = [history[0]];
    } else {
      app.stageHistory = history.filter((h) => new Date(h.at) <= now);
      app.stage = app.stageHistory[app.stageHistory.length - 1].to;
      if (app.firstReviewedAt && new Date(app.firstReviewedAt) > now) app.firstReviewedAt = undefined;
    }
    stage = app.stage;
    app.updatedAt = app.stageHistory[app.stageHistory.length - 1].at;
    app.markedForReview = stage === "ready_for_review" && rng.chance(0.05);

    if ((stage === "interview" || stage === "offer" || stage === "hired") && job.status === "open") {
      const upcoming = stage === "interview";
      const when = upcoming ? new Date(now.getTime() + rng.int(1, 12) * 86_400_000) : new Date(now.getTime() - rng.int(2, 10) * 86_400_000);
      when.setUTCHours(rng.pick([22, 23, 0, 1, 3, 4, 5]), rng.pick([0, 30]), 0, 0);
      const interview: Interview = {
        id: id("int"),
        orgId: job.orgId,
        jobId: job.id,
        applicationId: app.id,
        candidateId: app.candidateId,
        scheduledAt: when.toISOString(),
        durationMinutes: rng.pick([30, 45, 60]),
        timezone: CITIES[jobDefs[jobs.indexOf(job)].cityKey].timezone,
        format: rng.weighted([
          ["video", 5],
          ["onsite", 3],
          ["phone", 2],
        ] as const),
        locationOrLink: "",
        interviewerIds: [recruiter],
        status: upcoming
          ? rng.weighted([
              ["confirmed", 6],
              ["proposed", 3],
              ["reschedule_requested", 1],
            ] as const)
          : "completed",
        feedback: upcoming
          ? []
          : [
              {
                id: id("fb"),
                authorId: recruiter,
                recommendation: rng.weighted([
                  ["strong_yes", 4],
                  ["yes", 5],
                ] as const),
                notes: "Clear communicator with relevant, recent experience. Availability confirmed in interview.",
                at: when.toISOString(),
              },
            ],
        calendarSync: "not_connected",
        createdAt: plusHours(app.appliedAt, 30),
        updatedAt: plusHours(app.appliedAt, 30),
      };
      interview.locationOrLink =
        interview.format === "onsite" ? job.location.label : interview.format === "video" ? "Video link added when calendar integration is connected" : "Phone — candidate's number on file";
      interviews.push(interview);
    }
  }

  // Jonah's café interview (upcoming, proposed) to demonstrate candidate confirmation.
  const samInterviewAt = new Date(now.getTime() + 3 * 86_400_000);
  samInterviewAt.setUTCHours(23, 0, 0, 0);
  interviews.push({
    id: "int_sam_cafe",
    orgId: DEMO_IDS.northwind,
    jobId: DEMO_IDS.cafeJob,
    applicationId: samCafe.id,
    candidateId: sam.id,
    scheduledAt: samInterviewAt.toISOString(),
    durationMinutes: 30,
    timezone: "Australia/Sydney",
    format: "onsite",
    locationOrLink: "Northwind Kitchen, Surry Hills",
    interviewerIds: [DEMO_IDS.daniel, DEMO_IDS.priya],
    status: "proposed",
    feedback: [],
    calendarSync: "not_connected",
    createdAt: daysAgo(5),
    updatedAt: daysAgo(5),
  });
  samCafe.stage = "interview";
  samCafe.stageHistory.push({ from: "shortlisted", to: "interview", at: daysAgo(5), by: DEMO_IDS.daniel });
  samCafe.updatedAt = daysAgo(5);

  // -------------------------------------------------------------------------
  // Shortlists, talent pools, invitations
  // -------------------------------------------------------------------------
  const flagshipApps = applications.filter((a) => a.jobId === DEMO_IDS.flagshipJob);
  const shortlists = [
    {
      id: "sl_flagship_weekend",
      orgId: DEMO_IDS.northwind,
      jobId: DEMO_IDS.flagshipJob,
      name: "Weekend crew — first round",
      applicationIds: flagshipApps
        .filter((a) => a.stage === "shortlisted")
        .slice(0, 18)
        .map((a) => a.id),
      createdBy: DEMO_IDS.daniel,
      createdAt: daysAgo(6),
    },
  ];

  const discoverable = candidates.filter((c) => c.marketplace.discoverable && !c.applicantOnly);
  const talentPools = [
    {
      id: "tp_hospitality",
      orgId: DEMO_IDS.northwind,
      name: "Hospitality leaders",
      description: "Experienced café and venue supervisors in Sydney.",
      candidateIds: discoverable
        .filter((c) => c.skills.includes("Team leadership"))
        .slice(0, 12)
        .map((c) => c.id),
      createdBy: DEMO_IDS.maya,
      createdAt: daysAgo(40),
    },
    {
      id: "tp_engineers",
      orgId: DEMO_IDS.northwind,
      name: "Frontend engineers",
      description: "React and TypeScript engineers open to opportunities.",
      candidateIds: discoverable
        .filter((c) => c.skills.includes("React"))
        .slice(0, 10)
        .map((c) => c.id),
      createdBy: DEMO_IDS.daniel,
      createdAt: daysAgo(25),
    },
  ];

  const receptionJob = jobs.find((j) => j.title === "Medical Receptionist")!;
  const candidateInvitations = [
    {
      id: "inv_sam_reception",
      orgId: DEMO_IDS.harbourline,
      jobId: receptionJob.id,
      candidateId: sam.id,
      message: "Hi Jonah — your customer service background looks like a great fit for our Fitzroy clinic front desk. Would you like to apply?",
      status: "pending" as const,
      sentBy: DEMO_IDS.grace,
      sentAt: daysAgo(1),
    },
    ...discoverable
      .filter((c) => c.location.city === "Sydney")
      .slice(0, 6)
      .map((c, i) => ({
        id: id("inv"),
        orgId: DEMO_IDS.northwind,
        jobId: DEMO_IDS.cafeJob,
        candidateId: c.id,
        message: "We think you'd be a great fit for our café supervisor role.",
        status: (["pending", "accepted", "declined", "pending", "info_requested", "accepted"] as const)[i],
        sentBy: DEMO_IDS.daniel,
        sentAt: daysAgo(10 - i),
      })),
  ];

  const relaxedRequirements = flagship.requirements.map((req) => (req.spec.type === "time_range" ? { ...req, kind: "preferred" as const, weight: 15 } : req));
  const hiringScenarios = [
    {
      id: "hs_relax_saturday",
      orgId: DEMO_IDS.northwind,
      jobId: flagship.id,
      name: "Make Saturday evenings preferred",
      requirements: relaxedRequirements,
      baseRequirementsVersion: 1,
      createdBy: DEMO_IDS.maya,
      createdAt: daysAgo(4),
    },
  ];

  // -------------------------------------------------------------------------
  // Billing, usage, notifications, audit, ops
  // -------------------------------------------------------------------------
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
  const subscriptions = organisations.map((o) => ({
    id: `sub_${o.slug}`,
    orgId: o.id,
    planId: o.planId,
    status: o.id === DEMO_IDS.atlas ? ("trialing" as const) : ("active" as const),
    provider: "mock" as const,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: false,
    trialEndsAt: o.id === DEMO_IDS.atlas ? daysAhead(9) : undefined,
  }));
  const invoices = organisations
    .filter((o) => o.planId !== "free")
    .flatMap((o) =>
      [1, 2, 3, 4].map((m) => {
        const d = new Date(now.getFullYear(), now.getMonth() - m + 1, 1);
        return {
          id: id("inv"),
          orgId: o.id,
          amount: DEFAULT_PLANS.find((p) => p.id === o.planId)!.priceMonthly ?? 0,
          currency: "USD",
          status: "paid" as const,
          periodLabel: d.toLocaleDateString("en", { month: "long", year: "numeric" }),
          issuedAt: d.toISOString(),
          provider: "mock" as const,
        };
      }),
    );

  const usage = applications.filter((a) => new Date(a.appliedAt) >= new Date(periodStart)).reduce<Record<string, number>>((acc, a) => ({ ...acc, [a.orgId]: (acc[a.orgId] ?? 0) + 1 }), {});
  const usageEvents = Object.entries(usage).map(([orgId, quantity]) => ({ id: id("use"), orgId, kind: "application_processed" as const, quantity, at: now.toISOString() }));

  const samFlagshipChat: Conversation = {
    id: "chat_sam_flagship",
    orgId: DEMO_IDS.northwind,
    candidateId: DEMO_IDS.samCandidate,
    messages: [
      {
        id: "msg_sam_f1",
        senderUserId: DEMO_IDS.daniel,
        body: "Hi Jonah — thanks for applying to the Pitt Street flagship role. Are you free for a quick call this week?",
        at: daysAgo(1, 2),
      },
      {
        id: "msg_sam_f2",
        senderUserId: DEMO_IDS.sam,
        body: "Hi Daniel — yes, Thursday afternoon works well for me.",
        at: daysAgo(1, 1),
      },
      {
        id: "msg_sam_f3",
        senderUserId: DEMO_IDS.maya,
        body: "Great to hear. I'll send a couple of interview times shortly.",
        at: daysAgo(0, 3),
      },
    ],
    createdAt: daysAgo(1, 2),
    updatedAt: daysAgo(0, 3),
    candidateLastReadAt: daysAgo(1, 0),
    employerLastReadAt: daysAgo(0, 3),
  };
  const samCafeChat: Conversation = {
    id: "chat_sam_cafe",
    orgId: DEMO_IDS.northwind,
    candidateId: DEMO_IDS.samCandidate,
    messages: [
      {
        id: "msg_sam_c1",
        senderUserId: DEMO_IDS.daniel,
        body: "Jonah, we'd love to shortlist you for Café Shift Supervisor. Any questions about the weekend roster?",
        at: daysAgo(5),
      },
      {
        id: "msg_sam_c2",
        senderUserId: DEMO_IDS.sam,
        body: "Thanks! Happy with weekend mornings — looking forward to it.",
        at: daysAgo(4),
      },
    ],
    createdAt: daysAgo(5),
    updatedAt: daysAgo(4),
    candidateStarred: true,
    candidateLastReadAt: daysAgo(4),
    employerStarred: true,
    // Employer hasn't opened since Jonah replied — shows as unread on the employer inbox.
  };
  const chatSnippets = [
    "Thanks for getting back to me — I'm free Wednesday afternoon.",
    "Could you share a bit more about the weekend roster?",
    "I've updated my availability for Saturdays.",
    "Happy to come in for a trial shift next week.",
    "Just confirming I have a current RSA.",
    "Is the role still open? I'm very interested.",
    "I can start as early as next Monday.",
    "Thanks! Looking forward to hearing from you.",
    "Would remote onboarding be possible for the first week?",
    "I've attached an updated reference from my last manager.",
    "Sorry for the delay — yes, I can work evenings.",
    "Quick question about the uniform policy.",
    "I'm available for a phone screen tomorrow morning.",
    "Great news on the shortlist — thank you!",
    "Can we reschedule our chat to Friday?",
    "I've got retail experience at Westfield too.",
    "Please let me know if you need anything else.",
    "Confirming I can do the closing shifts.",
  ] as const;
  const employerOpeners = [
    "Thanks for applying — do you have time for a quick chat this week?",
    "We liked your profile. Are you still looking?",
    "Could you confirm your Saturday availability?",
    "Following up on your application — any questions for us?",
    "We'd love to shortlist you. Free for a call?",
  ] as const;

  const seenCandidates = new Set<string>([DEMO_IDS.samCandidate]);
  const extraChats: Conversation[] = [];
  for (const app of applications) {
    if (app.orgId !== DEMO_IDS.northwind || seenCandidates.has(app.candidateId)) continue;
    seenCandidates.add(app.candidateId);
    const i = extraChats.length;
    if (i >= 18) break;
    const cand = candidates.find((c) => c.id === app.candidateId);
    const opener = employerOpeners[i % employerOpeners.length]!;
    const reply = chatSnippets[i % chatSnippets.length]!;
    const employerUser = i % 3 === 0 ? DEMO_IDS.maya : i % 3 === 1 ? DEMO_IDS.daniel : DEMO_IDS.priya;
    const candidateSender = cand?.userId ?? `shadow:${app.candidateId}`;
    const openedAt = daysAgo(2 + (i % 10), i % 8);
    const repliedAt = daysAgo(1 + (i % 6), (i * 2) % 10);
    const unreadForEmployer = i % 3 !== 0; // ~2/3 unread
    const starred = i % 5 === 0;
    const messages: Conversation["messages"] = [
      { id: `msg_demo_${i}_1`, senderUserId: employerUser, body: opener, at: openedAt },
      { id: `msg_demo_${i}_2`, senderUserId: candidateSender, body: reply, at: repliedAt },
    ];
    // For a few threads, employer spoke last so they appear as read.
    if (!unreadForEmployer) {
      messages.push({
        id: `msg_demo_${i}_3`,
        senderUserId: employerUser,
        body: "Perfect — I'll send times shortly.",
        at: daysAgo(i % 4, 1),
      });
    }
    const updatedAt = messages[messages.length - 1]!.at;
    extraChats.push({
      id: `chat_demo_${String(i + 1).padStart(2, "0")}`,
      orgId: DEMO_IDS.northwind,
      candidateId: app.candidateId,
      messages,
      createdAt: openedAt,
      updatedAt,
      employerStarred: starred,
      employerLastReadAt: unreadForEmployer ? undefined : updatedAt,
      candidateLastReadAt: updatedAt,
    });
  }

  const conversations: Conversation[] = [samFlagshipChat, samCafeChat, ...extraChats];

  notifications.push(
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "message",
      section: "job_search" as const,
      title: "Maya Chen from Northwind Collective messaged you",
      body: samFlagshipChat.messages[2]!.body,
      href: `/candidate/messages/${samFlagshipChat.id}`,
      createdAt: daysAgo(0, 3),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "invitation",
      section: "job_search" as const,
      title: "Harbourline Health invited you to apply",
      body: "Medical Receptionist · Fitzroy",
      href: "/candidate/invitations",
      createdAt: daysAgo(1),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "interview",
      section: "job_search" as const,
      title: "Interview proposed: Café Shift Supervisor",
      body: "Northwind Kitchen, Surry Hills — please confirm",
      href: "/candidate/applications",
      createdAt: daysAgo(5),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "status_change",
      section: "job_search" as const,
      title: "Application update: Retail Team Member",
      body: "Northwind Collective moved you to Ready for review.",
      href: "/candidate/applications",
      createdAt: daysAgo(2),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "shift",
      section: "my_job" as const,
      title: "Shift proposed: Floor team",
      body: "Northwind · Pitt Street — review and respond. Accepting does not confirm the shift.",
      href: "/candidate/employee?view=schedule",
      createdAt: daysAgo(0, 2),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "roster",
      section: "my_job" as const,
      title: "Roster updated for this week",
      body: "Two new shift proposals were added to your schedule.",
      href: "/candidate/employee?view=schedule",
      createdAt: daysAgo(1, 4),
      readAt: daysAgo(1, 2),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "message",
      section: "my_job" as const,
      title: "New team message",
      body: "Reminder: bring your RSA card to tomorrow’s opening shift.",
      href: "/candidate/employee?view=team",
      createdAt: daysAgo(0, 5),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "payroll",
      section: "my_job" as const,
      title: "Timesheet approved",
      body: "Pitt Street · last Saturday was approved.",
      href: "/candidate/employee?view=timesheets",
      createdAt: daysAgo(3),
      readAt: daysAgo(2),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.sam,
      kind: "employment",
      section: "my_job" as const,
      title: "Contract ready to sign",
      body: "Review and sign your contract (synthetic demo signing).",
      href: "/candidate/employee?view=employment",
      createdAt: daysAgo(4),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.maya,
      kind: "system",
      section: "hiring" as const,
      title: "2,400 applications received for Pitt Street",
      body: "Autopilot has requested missing details from candidates with incomplete answers.",
      href: `/employer/jobs/${DEMO_IDS.flagshipJob}`,
      createdAt: daysAgo(1),
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.maya,
      kind: "match_update",
      section: "hiring" as const,
      title: "18 candidates now meet essentials after clarifications",
      body: "Retail Team Member — Pitt Street Flagship",
      href: `/employer/jobs/${DEMO_IDS.flagshipJob}/applications?essential=meets`,
      createdAt: daysAgo(0, 6),
      actionRequired: true,
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.maya,
      kind: "status_change",
      section: "hiring" as const,
      title: "New application: Jonah Kim",
      body: "Retail Team Member · Meets essentials",
      href: "/employer/candidates",
      createdAt: daysAgo(0, 1),
      actionRequired: true,
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.maya,
      kind: "employment",
      section: "workplace" as const,
      title: "Leave request: Floor team member",
      body: "annual · review and approve in People",
      href: "/employer/employees",
      createdAt: daysAgo(0, 2),
      actionRequired: true,
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.maya,
      kind: "payroll",
      section: "workplace" as const,
      title: "Timesheet submitted for approval",
      body: "Pitt Street · last Saturday",
      href: "/employer/timesheets",
      createdAt: daysAgo(0, 4),
      actionRequired: true,
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.maya,
      kind: "shift",
      section: "workplace" as const,
      title: "Shift proposal accepted — confirm cover",
      body: "Floor team · confirm on the roster to lock it in",
      href: "/employer/roster",
      createdAt: daysAgo(1, 2),
      actionRequired: true,
    },
    {
      id: id("ntf"),
      userId: DEMO_IDS.daniel,
      kind: "interview",
      section: "hiring" as const,
      title: "Interview reschedule requested",
      body: "A candidate asked to reschedule — review in Interviews.",
      href: "/employer/interviews",
      createdAt: daysAgo(0, 3),
      actionRequired: true,
    },
  );

  const auditLogs = [
    { id: id("aud"), orgId: DEMO_IDS.northwind, actorId: DEMO_IDS.maya, action: "job.published", targetType: "job", targetId: DEMO_IDS.flagshipJob, at: flagship.publishedAt! },
    {
      id: id("aud"),
      orgId: DEMO_IDS.northwind,
      actorId: DEMO_IDS.maya,
      action: "requirements.updated",
      targetType: "job",
      targetId: DEMO_IDS.flagshipJob,
      detail: "Initial requirements (v1)",
      at: flagship.createdAt,
    },
  ];

  const importJobs = [
    {
      id: "imp_seed_1",
      orgId: DEMO_IDS.northwind,
      jobId: DEMO_IDS.flagshipJob,
      fileName: "seek-export-week1.csv",
      status: "completed_with_errors" as const,
      totalRows: 212,
      importedRows: 204,
      duplicateRows: 5,
      errorRows: 3,
      errors: [
        { row: 17, message: "email: Invalid email address" },
        { row: 88, message: "fullName: Name is required" },
        { row: 140, message: "email: Invalid email address" },
      ],
      createdBy: DEMO_IDS.daniel,
      createdAt: daysAgo(18),
    },
  ];

  const supportIssues = [
    { id: id("sup"), orgId: DEMO_IDS.atlas, subject: "How do I connect our careers page?", status: "open" as const, kind: "support" as const, createdAt: daysAgo(1) },
    { id: id("sup"), subject: "Report: suspicious job listing (fictional example)", status: "open" as const, kind: "abuse_report" as const, createdAt: daysAgo(3) },
    { id: id("sup"), orgId: DEMO_IDS.kestrel, subject: "CSV import column mapping question", status: "resolved" as const, kind: "support" as const, createdAt: daysAgo(12) },
  ];

  const seeded: DemoState = {
    version: DEMO_STATE_VERSION,
    seededAt: now.toISOString(),
    users,
    credentials,
    organisations,
    members,
    permissionSets: [],
    orgInvitations: [{ id: "oinv_1", orgId: DEMO_IDS.northwind, email: "new.recruiter@northwind.demo", role: "recruiter", invitedBy: DEMO_IDS.maya, createdAt: daysAgo(2), status: "pending" }],
    jobs,
    candidates,
    applications,
    clarifications,
    conversations,
    shortlists,
    savedFilters: [
      { id: "sf_1", orgId: DEMO_IDS.northwind, userId: DEMO_IDS.daniel, name: "Meets essentials · 70+ preference", query: "essential=meets&minScore=70&sort=score", createdAt: daysAgo(5) },
    ],
    interviews,
    talentPools,
    candidateInvitations,
    hiringScenarios,
    plans: DEFAULT_PLANS,
    subscriptions,
    usage: usageEvents,
    invoices,
    notifications,
    auditLogs,
    dataAccessLogs: [],
    importJobs,
    matchingRuns: [],
    supportIssues,
    deletionRequests: [],
  };
  return ensureWorkforce(ensureOrgVerification(ensureAccessModel(seeded, DEMO_MEMBER_PROFILES), now), now);
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

interface DateHelpers {
  now: Date;
  daysAgo: (d: number, h?: number) => string;
  daysAhead: (d: number) => string;
  dateOnly: (iso: string) => string;
}

const HOURLY_BASE: Record<string, { amount: number; period: PayPeriod }> = {
  Retail: { amount: 30, period: "hour" },
  Hospitality: { amount: 32, period: "hour" },
  Healthcare: { amount: 38, period: "hour" },
  Technology: { amount: 120000, period: "year" },
  Administration: { amount: 72000, period: "year" },
  Logistics: { amount: 13.5, period: "hour" },
  Education: { amount: 23, period: "hour" },
  Manufacturing: { amount: 23, period: "hour" },
};

const QUALS_BY_INDUSTRY: Record<string, [string, number][]> = {
  Retail: [["First Aid Certificate", 0.2]],
  Hospitality: [
    ["RSA", 0.72],
    ["Food Safety Supervisor", 0.28],
    ["First Aid Certificate", 0.2],
  ],
  Healthcare: [
    ["Certificate III in Individual Support", 0.55],
    ["AHPRA Registration", 0.25],
    ["First Aid Certificate", 0.5],
    ["Police check", 0.45],
  ],
  Technology: [["AWS Certified Cloud Practitioner", 0.15]],
  Administration: [["Certificate IV in Business Administration", 0.3]],
  Logistics: [["Forklift Licence", 0.42]],
  Education: [
    ["Early Childhood Education Diploma", 0.45],
    ["Vulnerable sector check", 0.6],
    ["First Aid Certificate", 0.6],
  ],
  Manufacturing: [
    ["Forklift Licence", 0.2],
    ["Six Sigma Yellow Belt", 0.15],
  ],
};

type Pattern = "weekday_day" | "evenings_weekends" | "weekends_only" | "flexible" | "student" | "nights" | "unspecified";

function availabilityFor(rng: Rng, pattern: Pattern, timezone: string): WeeklyAvailability {
  const av = emptyAvailability(timezone);
  const set = (d: Weekday, start: number, end: number | null) => {
    av.days[d] = { status: "available", blocks: [{ start: hm(start), end: end === null ? null : hm(end) }] };
  };
  const off = (d: Weekday) => (av.days[d] = { status: "unavailable", blocks: [] } satisfies DayAvailability);
  const weekdays: Weekday[] = ["mon", "tue", "wed", "thu", "fri"];
  switch (pattern) {
    case "weekday_day":
      weekdays.forEach((d) => set(d, rng.pick([7, 8, 9]), rng.pick([16, 17, 18])));
      off("sat");
      off("sun");
      break;
    case "evenings_weekends":
      weekdays.forEach((d) => (rng.chance(0.75) ? set(d, 16, rng.pick([21, 22, 23])) : off(d)));
      set("sat", rng.pick([8, 9, 10]), rng.pick([18, 20, 21, 22]));
      set("sun", rng.pick([8, 9, 10]), rng.pick([17, 18, 20]));
      break;
    case "weekends_only":
      weekdays.forEach(off);
      set("sat", rng.pick([7, 8, 9]), rng.pick([17, 19, 20, 22]));
      set("sun", rng.pick([7, 8, 9]), rng.pick([16, 18, 20]));
      break;
    case "flexible":
      WEEKDAYS.forEach((d) => (rng.chance(0.88) ? set(d, rng.pick([6, 7, 8]), rng.pick([20, 21, 22])) : off(d)));
      break;
    case "student":
      weekdays.forEach((d) => (rng.chance(0.6) ? set(d, rng.pick([13, 14, 15]), rng.pick([20, 21])) : off(d)));
      set("sat", 9, rng.pick([17, 21]));
      if (rng.chance(0.7)) set("sun", 10, 18);
      else off("sun");
      break;
    case "nights":
      weekdays.forEach((d) => (rng.chance(0.85) ? set(d, 17, 24) : off(d)));
      off("sat");
      if (rng.chance(0.4)) set("sun", 17, 24);
      else off("sun");
      break;
    case "unspecified":
      break;
  }
  av.maxWeeklyHours = rng.pick([20, 25, 30, 38, 40]);
  av.minWeeklyHours = rng.chance(0.5) ? rng.pick([10, 15, 20]) : undefined;
  return av;
}

function makeCandidate(rng: Rng, cid: string, city: DemoCity, industry: string, d: DateHelpers, applicantOnly: boolean): Candidate {
  const first = rng.pick(FIRST_NAMES);
  const last = rng.pick(LAST_NAMES);
  const sub = rng.pick(city.suburbs);
  const years = rng.weighted([
    [0, 8],
    [1, 16],
    [2, 16],
    [3, 14],
    [4, 10],
    [5, 10],
    [7, 10],
    [10, 8],
    [14, 6],
  ] as const);
  const secondIndustry = rng.chance(0.3) ? rng.pick(Object.keys(SKILLS_BY_INDUSTRY)) : undefined;
  const skills = Array.from(new Set([...rng.sample(SKILLS_BY_INDUSTRY[industry], rng.int(2, 5)), ...(secondIndustry ? rng.sample(SKILLS_BY_INDUSTRY[secondIndustry], 1) : [])]));
  const quals: QualificationFact[] = [];
  for (const [name, p] of QUALS_BY_INDUSTRY[industry] ?? []) {
    if (!rng.chance(p)) continue;
    const expiring = /First Aid|RSA|Forklift|Police|Vulnerable|AHPRA/.test(name);
    quals.push({
      name,
      issuer: undefined,
      expiresAt: expiring ? d.dateOnly(rng.chance(0.12) ? d.daysAgo(rng.int(10, 200)) : d.daysAhead(rng.int(30, 900))) : undefined,
      source: rng.weighted([
        ["self_reported", 55],
        ["evidence_uploaded", 35],
        ["employer_confirmed", 10],
      ] as const),
    });
  }
  const pattern: Pattern =
    industry === "Logistics"
      ? rng.weighted([
          ["nights", 45],
          ["flexible", 25],
          ["weekday_day", 20],
          ["unspecified", 10],
        ] as const)
      : industry === "Technology" || industry === "Administration"
        ? rng.weighted([
            ["weekday_day", 75],
            ["flexible", 15],
            ["unspecified", 10],
          ] as const)
        : rng.weighted([
            ["evenings_weekends", 26],
            ["weekends_only", 12],
            ["flexible", 22],
            ["student", 20],
            ["weekday_day", 12],
            ["unspecified", 8],
          ] as const);
  const availability = availabilityFor(rng, pattern, city.timezone);
  const base = HOURLY_BASE[industry];
  const salaryAmount = base.period === "hour" ? round2(base.amount * rng.float(0.88, 1.18)) : Math.round((base.amount * rng.float(0.8, 1.45)) / 1000) * 1000;
  const titles = TITLES_BY_INDUSTRY[industry];
  const experience: ExperienceEntry[] = [];
  let cursorYearsAgo = 0;
  const roles = Math.min(3, Math.max(years > 0 ? 1 : 0, Math.ceil(years / 3)));
  for (let k = 0; k < roles; k++) {
    const span = Math.max(1, Math.round(years / Math.max(1, roles)));
    experience.push({
      id: `${cid}-exp${k}`,
      title: rng.pick(titles),
      employer: rng.pick(PREVIOUS_EMPLOYERS[industry]),
      industry,
      startDate: d.dateOnly(d.daysAgo((cursorYearsAgo + span) * 365)),
      endDate: k === 0 && rng.chance(0.5) ? undefined : d.dateOnly(d.daysAgo(cursorYearsAgo * 365 + 30)),
      responsibilities: "Day-to-day duties in a busy team environment.",
      source: rng.chance(0.4) ? "resume_extracted" : "self_reported",
    });
    cursorYearsAgo += span;
  }
  const profileAge = rng.weighted([
    [rng.int(0, 20), 50],
    [rng.int(21, 80), 30],
    [rng.int(81, 220), 20],
  ] as const);
  const discoverable = !applicantOnly && rng.chance(0.58);
  const hoursMin = rng.pick([8, 15, 20, 25, 30]);
  return {
    id: cid,
    fullName: `${first} ${last}`,
    preferredName: first,
    email: `${first}.${last}.${cid.slice(-4)}`.toLowerCase().replace(/[^a-z0-9.]/g, "") + "@example.demo",
    phone: undefined,
    location: { lat: sub.lat + rng.float(-0.03, 0.03), lng: sub.lng + rng.float(-0.03, 0.03), label: sub.label, city: city.city, country: city.country },
    headline: `${rng.pick(titles)} · ${years} yr${years === 1 ? "" : "s"} experience`,
    summary: `${industry} professional based in ${sub.label}.`,
    searchStatus: rng.weighted([
      ["actively_looking", 55],
      ["open_to_opportunities", 30],
      ["not_looking", 8],
      ["temporarily_unavailable", 7],
    ] as const),
    experience,
    skills,
    qualifications: quals,
    yearsExperience: years,
    availability,
    preferences: {
      desiredTitles: rng.sample(titles, 2),
      industries: secondIndustry ? [industry, secondIndustry] : [industry],
      employmentTypes: rng.sample<EmploymentType>(["full_time", "part_time", "casual", "contract"], rng.int(1, 3)),
      arrangements: industry === "Technology" ? rng.sample<WorkArrangement>(["hybrid", "remote", "onsite"], rng.int(1, 3)) : ["onsite"],
      salary: { amount: salaryAmount, currency: city.currency, period: base.period },
      weeklyHours: { min: hoursMin, max: Math.min(45, hoursMin + rng.pick([10, 15, 20])) },
      preferredLocations: [sub.label],
      maxCommuteKm: rng.pick([5, 10, 15, 20, 30, 40]),
      startDate: d.dateOnly(d.daysAhead(rng.int(0, 45))),
      willingToRelocate: rng.chance(0.1),
    },
    workRights: rng.weighted([
      [true, 92],
      [false, 4],
      [undefined, 4],
    ] as const),
    marketplace: { discoverable, paused: false, hiddenOrgIds: [] },
    consents: [
      { id: `${cid}-c1`, type: "application_processing", granted: true, at: d.daysAgo(profileAge + 1), context: "Submitted an application" },
      ...(discoverable ? [{ id: `${cid}-c2`, type: "marketplace_discovery" as const, granted: true, at: d.daysAgo(profileAge), context: "Opted in from privacy settings" }] : []),
    ],
    notificationPrefs: { inApp: true, email: false, clarificationRequests: true, invitations: discoverable, jobRecommendations: discoverable, maxClarificationsPerWeek: 3 },
    profileUpdatedAt: d.daysAgo(profileAge),
    availabilityUpdatedAt: d.daysAgo(profileAge + rng.int(0, 30)),
    salaryUpdatedAt: d.daysAgo(profileAge + rng.int(0, 60)),
    createdAt: d.daysAgo(profileAge + rng.int(5, 200)),
    applicantOnly,
    isDemo: true,
  };
}

function makeSam(d: DateHelpers): Candidate {
  const av = emptyAvailability("Australia/Sydney");
  av.days.mon = { status: "unavailable", blocks: [] };
  av.days.tue = { status: "available", blocks: [{ start: hm(9), end: hm(17) }] };
  av.days.wed = { status: "available", blocks: [{ start: hm(12), end: hm(18) }] };
  av.days.thu = { status: "available", blocks: [{ start: hm(16), end: hm(22) }] };
  av.days.fri = { status: "available", blocks: [{ start: hm(16), end: hm(22) }] };
  av.days.sat = { status: "available", blocks: [{ start: hm(9), end: null }] };
  av.days.sun = { status: "available", blocks: [{ start: hm(7), end: hm(18) }] };
  av.maxWeeklyHours = 30;
  av.minWeeklyHours = 18;
  return {
    id: DEMO_IDS.samCandidate,
    userId: DEMO_IDS.sam,
    fullName: "Jonah Kim",
    preferredName: "Jonah",
    email: "jonah.kim@example.demo",
    phone: "+61 400 000 000",
    location: { lat: -33.8979, lng: 151.1794, label: "Newtown", city: "Sydney", country: "Australia" },
    headline: "Retail & café all-rounder · 3 years customer-facing experience",
    summary: "Friendly, reliable team member who loves busy service. Barista-trained with retail floor and register experience.",
    searchStatus: "actively_looking",
    experience: [
      {
        id: "sam-exp1",
        title: "Barista & Café All-rounder",
        employer: "The Copper Kettle",
        industry: "Hospitality",
        startDate: d.dateOnly(d.daysAgo(540)),
        responsibilities: "Coffee service, cash handling, opening and closing.",
        source: "self_reported",
      },
      {
        id: "sam-exp2",
        title: "Retail Assistant",
        employer: "Lumen Books",
        industry: "Retail",
        startDate: d.dateOnly(d.daysAgo(1100)),
        endDate: d.dateOnly(d.daysAgo(560)),
        responsibilities: "Customer service, POS, stock replenishment, window displays.",
        source: "resume_extracted",
      },
    ],
    skills: ["Customer service", "Cash handling", "Barista", "POS systems", "Visual merchandising", "Team leadership", "Rostering"],
    qualifications: [
      { name: "RSA", expiresAt: d.dateOnly(d.daysAhead(620)), source: "evidence_uploaded" },
      { name: "First Aid Certificate", expiresAt: d.dateOnly(d.daysAhead(210)), source: "self_reported" },
    ],
    yearsExperience: 3,
    availability: av,
    preferences: {
      desiredTitles: ["Retail Assistant", "Barista", "Shift Supervisor"],
      industries: ["Retail", "Hospitality"],
      employmentTypes: ["part_time", "casual"],
      arrangements: ["onsite"],
      salary: { amount: 31, currency: "AUD", period: "hour" },
      weeklyHours: { min: 18, max: 30 },
      preferredLocations: ["Newtown", "Sydney CBD", "Surry Hills"],
      maxCommuteKm: 12,
      startDate: d.dateOnly(d.daysAhead(7)),
      willingToRelocate: false,
    },
    workRights: true,
    marketplace: { discoverable: true, paused: false, hiddenOrgIds: [] },
    consents: [
      { id: "sam-c1", type: "application_processing", granted: true, at: d.daysAgo(40), context: "Created account" },
      { id: "sam-c2", type: "marketplace_discovery", granted: true, at: d.daysAgo(40), context: "Opted in during onboarding" },
      { id: "sam-c3", type: "clarification_messages", granted: true, at: d.daysAgo(40), context: "Default for applicants; can be turned off" },
    ],
    notificationPrefs: { inApp: true, email: true, clarificationRequests: true, invitations: true, jobRecommendations: true, maxClarificationsPerWeek: 5 },
    profileUpdatedAt: d.daysAgo(3),
    availabilityUpdatedAt: d.daysAgo(3),
    salaryUpdatedAt: d.daysAgo(40),
    createdAt: d.daysAgo(40),
    applicantOnly: false,
    isDemo: true,
  };
}

function buildApplication(rng: Rng, aid: string, job: Job, cand: Candidate, appliedAt: string, source: ApplicationSource): Application {
  const facts: Facts = profileToFacts(cand);
  // Introduce realistic gaps and ambiguity.
  if (facts.availability?.value.kind === "availability" && rng.chance(0.16)) {
    const av = structuredClone(facts.availability.value.value);
    if (av.days.sat.status === "available" && av.days.sat.blocks[0]) av.days.sat.blocks[0].end = null;
    facts.availability = { ...facts.availability, value: { kind: "availability", value: av } };
  }
  if (rng.chance(0.1)) delete facts.salary_expectation;
  if (rng.chance(0.25)) delete facts.start_date;
  if (rng.chance(0.05)) delete facts.work_rights;
  const pay = job.salary;
  if (pay && facts.salary_expectation?.value.kind === "money" && facts.salary_expectation.value.value.currency === pay.currency) {
    // Expectations given in the job's pay period where industries differ.
    const m = facts.salary_expectation.value.value;
    if (m.period !== pay.period) {
      const mid = (pay.min + pay.max) / 2;
      facts.salary_expectation = { ...facts.salary_expectation, value: { kind: "money", value: { amount: round2(mid * rng.float(0.85, 1.2)), currency: m.currency, period: pay.period } } };
    }
  }
  if (facts.years_experience && rng.chance(0.35)) {
    facts.years_experience = { ...facts.years_experience, source: "resume_extracted", confidence: round2(rng.float(0.62, 0.97)), evidence: `${cand.yearsExperience} years across listed roles` };
  }
  // Documents for document-evidence requirements.
  const docTypes = cand.qualifications.filter((q) => /Police|Vulnerable/.test(q.name) && q.source !== "self_reported").map((q) => q.name);
  if (docTypes.length) facts.documents = { value: { kind: "documents", value: docTypes }, source: "evidence_uploaded", updatedAt: appliedAt };
  return {
    id: aid,
    orgId: job.orgId,
    jobId: job.id,
    candidateId: cand.id,
    source,
    stage: "applied",
    stageHistory: [],
    facts,
    answers: {},
    documents: rng.chance(0.7)
      ? [
          {
            id: `${aid}-doc`,
            kind: "resume",
            fileName: `${cand.fullName.replace(/\s+/g, "-")}-CV.pdf`,
            mimeType: "application/pdf",
            sizeBytes: rng.int(80_000, 400_000),
            uploadedAt: appliedAt,
            storageKey: `demo/resumes/${aid}.pdf`,
          },
        ]
      : [],
    notes: [],
    markedForReview: false,
    appliedAt,
    updatedAt: appliedAt,
  };
}

function plusHours(iso: string, h: number) {
  return new Date(new Date(iso).getTime() + h * 3_600_000).toISOString();
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
