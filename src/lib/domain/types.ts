/**
 * Core domain model. Pure types only: no framework or storage dependencies.
 * Mirrors the PostgreSQL schema in supabase/migrations (see docs/DATABASE_SCHEMA.md).
 */

export type ID = string;
export type ISODate = string; // ISO-8601 timestamp or date (YYYY-MM-DD)

// ---------------------------------------------------------------------------
// Identity & organisations
// ---------------------------------------------------------------------------

export type OrgRole = "owner" | "admin" | "recruiter" | "hiring_manager";

export interface User {
  id: ID;
  email: string;
  name: string;
  /**
   * `platform_admin` is the existing operations console.
   * `portal_admin` is the separate Matchbase Admin Portal. It is stored on the
   * account, never inferred from the email typed at sign-in.
   */
  platformRole?: "platform_admin" | "portal_admin";
  /** Portal admins must replace the temporary password before the portal opens. */
  mustChangePassword?: boolean;
  candidateId?: ID;
  createdAt: ISODate;
  isDemo: boolean;
}

export interface Organisation {
  id: ID;
  name: string;
  slug: string;
  industry: string;
  headquarters: string;
  planId: PlanId;
  createdAt: ISODate;
  isDemo: boolean;
  settings: OrganisationSettings;
  /**
   * Canonical ABN for a *verified* organisation only. Unverified workspaces keep
   * the checked ABN on `verification.checkedAbn` so pending claims never reserve
   * or lock a company profile.
   */
  abn?: string;
  /** Official entity name from the ABR. `name` stays the name the organisation shows. */
  legalName?: string;
  tradingName?: string;
  /** Workplaces or store locations. Kept apart from the legal entity: one ABN can run many. */
  workplaces?: Workplace[];
  verification?: OrganisationVerification;
  /** Soft suspension: blocks publish and organisation outreach when set. */
  suspendedAt?: ISODate;
  suspendedReason?: string;
}

/**
 * A non-exclusive request to represent a business. Pending claims never grant
 * ownership, never set `Organisation.abn`, and never block other claimants.
 */
export type OrganisationClaimStatus = "pending" | "approved" | "rejected" | "closed";

export interface OrganisationClaim {
  id: ID;
  /** Private employer workspace that submitted the claim. */
  workspaceOrgId: ID;
  claimantUserId: ID;
  checkedAbn: string;
  submittedName: string;
  tradingName?: string;
  status: OrganisationClaimStatus;
  /** Set when this claim becomes the canonical verified organisation. */
  verifiedOrgId?: ID;
  reason?: string;
  createdAt: ISODate;
  updatedAt: ISODate;
  reviewedBy?: ID;
  reviewedAt?: ISODate;
}

export interface Workplace {
  id: ID;
  label: string;
  /** City or suburb shown on the workspace. Older records may only have a label. */
  location?: string;
  timezone?: string;
  industry?: "retail" | "hospitality" | "restaurants" | "other";
  /** Centre of the clock-in area. Clocking is only allowed within geofenceRadiusM of it. */
  latitude?: number;
  longitude?: number;
  geofenceRadiusM?: number;
}

/** Columns read for a workplace, and how a row becomes a Workplace. */
export const WORKPLACE_COLUMNS = "id, label, location, timezone, industry, latitude, longitude, geofence_radius_m";

export function workplaceFromRow(row: Record<string, unknown>): Workplace {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const industry = row.industry;
  return {
    id: String(row.id),
    label: String(row.label ?? ""),
    location: row.location ? String(row.location) : undefined,
    timezone: row.timezone ? String(row.timezone) : undefined,
    industry:
      industry === "retail" || industry === "hospitality" || industry === "restaurants" || industry === "other"
        ? industry
        : undefined,
    latitude: num(row.latitude),
    longitude: num(row.longitude),
    geofenceRadiusM: num(row.geofence_radius_m),
  };
}

/**
 * How far an organisation's legitimacy has been established.
 * Signup can reach `abn_validated` at most (business exists on ABR).
 * `business_verified` requires authority verification (staff/provider) and is
 * the only status that may publish or contact candidates as the organisation.
 */
export type VerificationStatus = "unverified" | "pending_review" | "abn_validated" | "business_verified" | "restricted";

export type AuthorityCheckStatus = "not_started" | "pending" | "passed" | "failed" | "manual_review";
export type IdentityCheckStatus = "not_started" | "pending" | "passed" | "failed" | "manual_review";

export interface OrganisationVerification {
  status: VerificationStatus;
  source: "abr" | "manual";
  checkedAt: ISODate;
  /** Why the organisation is in this state, in plain English (e.g. "ABN is cancelled"). */
  reason?: string;
  /** The ABN that was checked, even when it isn't stored on the organisation. */
  checkedAbn?: string;
  /** The official name the person confirmed as theirs. */
  confirmedName?: string;
  matchKind?: "likely" | "possible" | "none";
  /** Platform admin who last reviewed the business by hand. */
  reviewedBy?: ID;
  /** Layer-two identity check (provider or manual). Never auto-approved on failure. */
  identityCheck?: { status: IdentityCheckStatus; providerRef?: string; updatedAt?: ISODate; note?: string };
  /** Layer-three authority to represent the business. Required for business_verified. */
  authorityCheck?: { status: AuthorityCheckStatus; method?: string; providerRef?: string; updatedAt?: ISODate; note?: string };
  /** Company-domain email OTP passed during Fully verify. */
  domainEmailVerifiedAt?: ISODate;
  domainEmail?: string;
  /** Latest Fully-verify AI assessment summary (employer + admin visible). */
  aiAssessment?: VerificationAiAssessment;
  /** Evidence packs submitted via Fully verify your account. */
  submissions?: VerificationSubmission[];
  /** Guided business-verification application. Progress is resumed from here. */
  application?: BusinessVerificationApplication;
  /** Summary of the ABR answer at the time of the check. */
  abr?: {
    result: "active" | "inactive" | "not_found" | "unavailable";
    legalName?: string;
    entityType?: string;
    abnStatus?: string;
    businessNames?: string[];
  };
}

export type EmployerRelationship = "owner" | "director" | "sole_trader" | "manager" | "hr" | "authorised_representative" | "other";

export type AuthorityPathway = "existing_org" | "owner_director" | "sole_trader" | "staff";

/** Saved progress for the employer Verify workflow. Never itself a pass. */
export interface BusinessVerificationApplication {
  updatedAt: ISODate;
  step: 1 | 2 | 3 | 4 | 5;
  submittedAt?: ISODate;
  business?: {
    abn: string;
    tradingName: string;
    address: string;
    confirmed: boolean;
    lookupResult: "active" | "inactive" | "not_found" | "unavailable" | "format_invalid";
    legalName?: string;
    entityType?: string;
    abnStatus?: string;
    businessNames?: string[];
    gst?: string;
    registeredFrom?: string;
    unavailableReason?: string;
  };
  person?: {
    legalName: string;
    title: string;
    workEmail: string;
    phone: string;
    relationship: EmployerRelationship;
  };
  identity?: {
    status: "not_started" | "unavailable" | "pending" | "passed" | "failed";
    providerId: string;
    providerRef?: string;
    note: string;
    updatedAt: ISODate;
  };
  authority?: {
    pathway: AuthorityPathway;
    status: AuthorityCheckStatus;
    note: string;
    existingOrgId?: ID;
    existingOrgName?: string;
    accessRequestId?: ID;
    evidenceNote?: string;
  };
}

/**
 * A request to join an organisation that already holds a verified ABN.
 * Approval adds a membership. It never transfers or duplicates the organisation.
 */
export interface OrganisationAccessRequest {
  id: ID;
  abn: string;
  targetOrgId: ID;
  requesterUserId: ID;
  requesterOrgId: ID;
  relationship: EmployerRelationship;
  legalName: string;
  workEmail: string;
  status: "pending" | "approved" | "rejected";
  /** Role granted on approval. Never owner. */
  grantedRole?: Exclude<OrgRole, "owner">;
  createdAt: ISODate;
  decidedBy?: ID;
  decidedAt?: ISODate;
  note?: string;
}

export type VerificationMethod = "domain_email" | "business_documents" | "director_identity" | "address_proof" | "manual_review";

export type VerificationDocType =
  | "asic_extract"
  | "certificate_of_registration"
  | "ato_correspondence"
  | "bank_letter"
  | "utility_bill"
  | "commercial_lease"
  | "liability_insurance"
  | "industry_licence"
  | "franchise_agreement"
  | "government_id";

export type VerificationAiRecommendation = "approve" | "need_more_info" | "reject_for_review";

export interface VerificationAiFieldMatch {
  field: string;
  status: "matched" | "partial" | "missing" | "mismatch";
  detail: string;
}

export interface VerificationAiAssessment {
  score: number;
  recommendation: VerificationAiRecommendation;
  fields: VerificationAiFieldMatch[];
  summary: string;
  checklist?: string[];
  assessedAt: ISODate;
}

export interface VerificationEvidenceFile {
  id: ID;
  docType: VerificationDocType;
  fileName: string;
  storageKey?: string;
  mimeType?: string;
  sizeBytes?: number;
  /** Declared / OCR-stub fields for demo AI matching. */
  declaredName?: string;
  declaredAbn?: string;
  declaredAddress?: string;
}

export interface VerificationSubmission {
  id: ID;
  method: VerificationMethod;
  submittedAt: ISODate;
  submittedBy: ID;
  evidence: VerificationEvidenceFile[];
  /** Domain email used for OTP path. */
  domainEmail?: string;
  declarationAccepted?: boolean;
  officerName?: string;
  aiAssessment?: VerificationAiAssessment;
  note?: string;
}

/** Native payroll GL / payslip preferences persisted on the org (demo store). */
export interface PayrollOrgSettings {
  bankAccount: string;
  payg: string;
  wagesExpense: string;
  wagesPayable: string;
  superLiability: string;
  superExpense: string;
  employeeGroups: string;
  timesheetCategories: string;
  showAnnualSalary: boolean;
  showEmploymentBasis: boolean;
  helpBannerHidden: boolean;
  setupBannerHidden: boolean;
  updatedAt?: ISODate;
  history: { at: ISODate; byUserId: ID; byName: string; detail: string }[];
}

export interface OrganisationSettings {
  defaultCurrency: string;
  timezone: string;
  clarificationAutopilot: boolean;
  clarificationResponseDays: number;
  clarificationMaxReminders: number;
  pipelineStages: PipelineStageDef[];
  /** Optional native payroll organisation settings (demo persistence). */
  payroll?: PayrollOrgSettings;
  /**
   * Attendance clocking policy.
   * - unset / "casual_part_time_only" (default): casual & part_time must clock
   * - true: everyone who is not salaried full-time must clock
   * - false: clocking optional for all (salaried full-time never forced)
   */
  requireClocking?: boolean | "casual_part_time_only";
  /**
   * Industry chosen when the business was registered. Breaks follow this Fair Work award.
   * See WORKPLACE_INDUSTRIES. A job title is not a substitute.
   */
  workplaceIndustryId?: "retail" | "hospitality" | "restaurants" | "other";
  /** Unpaid meal length in minutes, used only when that award states a minimum and a maximum. */
  unpaidMealMinutes?: number;
  /**
   * Which Matchbase products this organisation may use.
   * Unset fields default to enabled so existing subscriptions are not silently narrowed.
   * Commercial Hiring-only / Teams-only SKUs are unresolved — see docs/PRODUCT_ROUTE_MAP.md.
   */
  enabledProducts?: { hiring?: boolean; teams?: boolean };
  /**
   * Company-wide payroll runs one pay cycle across workspaces.
   * Workspace payroll keeps people, timesheets, and pay runs inside the selected workspace.
   * Unset means company-wide.
   */
  payrollScope?: "company" | "workspace";
  /** Auto-roster staffing needs and shift rules, keyed by workplace id. */
  staffingPlans?: Record<string, StaffingPlan>;
  /** Clock-in tablets and the clock method per workplace. Written only by src/server/clock-kiosk.ts. */
  clockKiosk?: ClockKioskSettings;
  /** What staff see on their shifts at each workplace, keyed by workplace id. */
  staffInfo?: Record<string, WorkplaceStaffInfo>;
}

/** Who staff can see working with them on a shift. */
export type CoworkerVisibility = "everyone" | "area" | "hidden";

/** Shown to staff on every shift at a workplace: where to go, what to bring, who they're working with. */
export interface WorkplaceStaffInfo {
  /** Street address for directions, e.g. "9 Nicholson St, Carlton VIC 3053". */
  address?: string;
  /** Notes for every shift: entrance, dress code, what to bring. */
  notes?: string;
  /** Default "everyone": everyone working at the same time (grouped by area when it's a big team). */
  coworkers?: CoworkerVisibility;
  updatedAt?: string;
}

/** Which check a workplace uses for clocking in and out. */
export type ClockMethod = "location" | "scan_or_location" | "scan";

/** A tablet at a workplace that shows the clock-in QR code. */
export interface ClockKioskDevice {
  id: string;
  workplaceId: string;
  label: string;
  createdAt: string;
  createdBy: string;
  /** sha256 of the device secret kept in the tablet's cookie. Unset until paired. */
  secretHash?: string;
  /** sha256 of the one-time pairing secret. Cleared once paired. */
  pairHash?: string;
  pairExpiresAt?: string;
  pairedAt?: string;
  lastSeenAt?: string;
  revokedAt?: string;
}

export interface ClockKioskSettings {
  devices: ClockKioskDevice[];
  /** Clock method per workplace id. Unset = "location". */
  methods?: Record<string, ClockMethod>;
}

/** Auto-roster: staff needed in one time block. Minutes after midnight. */
export interface StaffingNeed {
  start: number;
  end: number;
  people: number;
}

export interface StaffingDay {
  /** Null when the workplace is closed that day. */
  open: number | null;
  close: number | null;
  needs: StaffingNeed[];
}

export interface StaffingPlan {
  days: Record<Weekday, StaffingDay>;
  /** Shortest shift the auto-roster may create. */
  minShiftMinutes: number;
  /** Longest shift the auto-roster may create. */
  maxShiftMinutes: number;
  /** Title put on auto-rostered shifts. */
  roleTitle: string;
  /** Staff can cancel a published shift up to this many hours before it starts. Default 24. */
  cancelCutoffHours?: number;
  /** Paid hours a week above which picking up a shift needs approval, and the auto-roster stops. Default 38. */
  weeklyApprovalHours?: number;
  updatedAt?: string;
}

export type PermissionLevel = "standard" | "enhanced" | "full";

/** A named bundle of permissions assigned to team members. Editing a set changes access for everyone in it. */
export type BuiltInPermissionSetKey = "full_access" | "recruiter" | "hiring_manager" | "workplace_manager" | "payroll_operator" | "payroll_approver" | "payroll_desk";

export interface PermissionSet {
  id: ID;
  orgId: ID;
  name: string;
  description: string;
  level: PermissionLevel;
  /** Permission keys (see src/lib/access/permissions.ts). */
  permissions: string[];
  /** Members with this set only see jobs they're assigned to or create. */
  assignedJobsOnly: boolean;
  builtIn?: BuiltInPermissionSetKey;
  /**
   * Last applied built-in catalog version (`BUILT_IN_DEFAULTS_VERSION`).
   * Absent/low on legacy sets — reconciliation uses historical fingerprints.
   */
  defaultsVersion?: number;
  createdAt: ISODate;
}

/** "all", or the cities a member can see and manage jobs in. */
export type MemberLocations = "all" | string[];

export interface OrgMember {
  id: ID;
  orgId: ID;
  userId: ID;
  /** "owner" is the account owner. For everyone else it mirrors the permission set (used for notifications and SQL policies). */
  role: OrgRole;
  title: string;
  /** Members whose set is limited to assigned jobs only see these jobs. */
  assignedJobIds: ID[];
  joinedAt: ISODate;
  /** Absent for the account owner, who always has every permission. */
  permissionSetId?: ID;
  /** Absent means all locations. */
  locations?: MemberLocations;
  /** Can contact Matchbase Support on behalf of the business. Always on for the account owner and Full access. */
  authorisedRepresentative?: boolean;
  phone?: string;
  legalName?: string;
  /** Personal passcode for sensitive areas. Only ever stored hashed. */
  passcodeHash?: string;
  passcodeUpdatedAt?: ISODate;
  passcodeFailures?: number;
  passcodeLockedUntil?: ISODate;
}

export interface OrgInvitation {
  id: ID;
  orgId: ID;
  email: string;
  role: OrgRole;
  invitedBy: ID;
  createdAt: ISODate;
  status: "pending" | "accepted" | "revoked";
  title?: string;
  assignedJobIds?: ID[];
  permissionSetId?: ID;
  locations?: MemberLocations;
  authorisedRepresentative?: boolean;
  phone?: string;
  legalName?: string;
  passcodeHash?: string;
}

// ---------------------------------------------------------------------------
// Shared value objects
// ---------------------------------------------------------------------------

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** Minutes since midnight (0–1440). */
export type Minutes = number;

export interface TimeBlock {
  start: Minutes;
  /** null = candidate said they are available from `start` but gave no finish time. */
  end: Minutes | null;
}

export interface DayAvailability {
  status: "available" | "unavailable" | "unknown";
  blocks: TimeBlock[];
}

export interface SlotConfirmation {
  day: Weekday;
  start: Minutes;
  end: Minutes;
  available: boolean;
  confirmedAt: ISODate;
  /** Confirmations go stale: after this instant they no longer count as confirmed. */
  expiresAt?: ISODate;
}

export interface WeeklyAvailability {
  timezone: string;
  days: Record<Weekday, DayAvailability>;
  maxWeeklyHours?: number;
  minWeeklyHours?: number;
  /** Explicit answers to slot-level clarification questions take precedence. */
  confirmations: SlotConfirmation[];
  /**
   * Dated exceptions. Legacy entries are `{date, note}` only (kind absent):
   * they carry no machine-readable times and must never be read as leave.
   * New entries set kind and, for kind="available", minute bounds.
   */
  exceptions: { date: ISODate; note: string; kind?: "note_only" | "leave" | "unavailable" | "available"; startsAtMinutes?: number; endsAtMinutes?: number }[];
}

export interface Money {
  amount: number;
  currency: string;
  period: PayPeriod;
}

export type PayPeriod = "hour" | "week" | "month" | "year";

export interface GeoPoint {
  lat: number;
  lng: number;
  label: string;
}

export type EmploymentType = "full_time" | "part_time" | "casual" | "contract" | "temporary" | "internship" | "other";

export type WorkArrangement = "onsite" | "hybrid" | "remote";

// ---------------------------------------------------------------------------
// Evidence & facts
// ---------------------------------------------------------------------------

/**
 * Provenance of a piece of candidate information. "employer_confirmed" is set
 * only when an authorised employer confirms that record. Uploading a file does not.
 */
export type EvidenceSource = "self_reported" | "resume_extracted" | "clarification" | "evidence_uploaded" | "employer_confirmed" | "verified";

export interface QualificationDocument {
  storageKey: string;
  fileName: string;
  mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
  uploadedAt: ISODate;
}

export interface QualificationFact {
  name: string;
  issuer?: string;
  /** Licence or certificate number. Never shown as proof of authenticity. */
  number?: string;
  /** Kept for licences that still have an expiry. New profile edits record `achievedAt` instead. */
  expiresAt?: ISODate;
  achievedAt?: ISODate;
  document?: QualificationDocument;
  /** Earlier files kept when a renewal is uploaded. Not shown to other employers. */
  previousDocuments?: QualificationDocument[];
  source: EvidenceSource;
  /** Chosen by the candidate so the right check can be offered. It does not verify the credential. */
  credentialKind?: "degree" | "vet" | "certificate" | "licence" | "industry";
}

export const COVER_PRESET_IDS = ["dusk", "coastal", "nature", "gradient", "geometric", "neutral", "colour", "atlas", "organic", "monochrome"] as const;
export type CoverPresetId = (typeof COVER_PRESET_IDS)[number];

export type ProfileCover = { kind: "preset"; id: CoverPresetId } | { kind: "upload"; storageKey: string; mimeType: ProfilePhoto["mimeType"]; uploadedAt: ISODate };

export type EmploymentVerificationStatus = "self_reported" | "requested" | "pending" | "documents_reviewed" | "verified" | "partial" | "disputed" | "unable_to_verify" | "expired" | "revoked";

export type VerifierAuthority = "owner" | "hr" | "manager";

/** Fields an external verifier actually confirmed. Candidate text is not overwritten. */
export interface ConfirmedEmploymentFields {
  workedThere: boolean;
  title?: string;
  startDate?: string;
  endDate?: string;
  /** Optional wording from the verifier, such as casual or full-time. Not required for a confirmation. */
  employmentType?: string;
}

/** A real confirmation. Uploaded evidence never sets `verified` by itself. */
export interface EmploymentVerification {
  status: EmploymentVerificationStatus;
  method?: "matchbase_employer" | "external_link" | "evidence";
  requestedAt?: ISODate;
  /** Changes when the candidate withdraws, so an old link stops working. */
  requestId?: string;
  /** SHA-256 of the opaque link secret. The raw token is never stored. */
  tokenHash?: string;
  expiresAt?: ISODate;
  /** Nominated employer contact. Never copied onto a shareable profile. */
  contactEmail?: string;
  contactName?: string;
  /** Who the candidate asked to confirm the role. The verifier still has to declare their own authority. */
  nominatedAuthority?: VerifierAuthority;
  /** The candidate's description of that person's role. Not proof of authority. */
  contactRole?: string;
  consentAt?: ISODate;
  reminderCount?: number;
  /** Honest email outcome. Never "sent" unless a provider accepted the message. */
  emailDelivery?: "not_configured";
  verifiedAt?: ISODate;
  verifiedByUserId?: ID;
  verifiedByName?: string;
  confirmerRole?: string;
  authority?: VerifierAuthority;
  confirmed?: ConfirmedEmploymentFields;
  /** Candidate's dispute note. Not shown to employers. */
  disputeNote?: string;
  /** Candidate hid this confirmation from employers. The record itself stays. */
  hiddenFromShare?: boolean;
  /** Private file. Never included on a shareable profile. */
  evidence?: QualificationDocument;
}

/** A skill an employer says they saw. It appears on the profile only after the candidate accepts. */
export interface SkillOffer {
  id: ID;
  name: string;
  experienceId?: ID;
  orgId?: ID;
  confirmedByUserId: ID;
  confirmedByName: string;
  at: ISODate;
  acceptedAt?: ISODate;
  declinedAt?: ISODate;
}

export type FactValue =
  | { kind: "boolean"; value: boolean }
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  | { kind: "choices"; value: string[] }
  | { kind: "date"; value: ISODate }
  | { kind: "availability"; value: WeeklyAvailability }
  | { kind: "money"; value: Money }
  | { kind: "location"; value: GeoPoint }
  | { kind: "qualifications"; value: QualificationFact[] }
  | { kind: "documents"; value: string[] };

export interface Fact {
  value: FactValue;
  source: EvidenceSource;
  /** 0–1. Only meaningful for extracted information. */
  confidence?: number;
  evidence?: string;
  updatedAt: ISODate;
  /**
   * Skill names on this fact that a verified role or an accepted skill offer supports.
   * Used to explain a preferred match. It does not decide whether a requirement is met.
   */
  verifiedValues?: string[];
}

/**
 * Standard attribute keys. Custom attributes use `custom:<slug>`.
 * Protected characteristics are deliberately absent and rejected by validation.
 */
export type LanguageLevel = "basic" | "conversational" | "fluent" | "native";
export const LANGUAGE_LEVELS: LanguageLevel[] = ["basic", "conversational", "fluent", "native"];
export interface SpokenLanguage {
  name: string;
  level: LanguageLevel;
}

export const STANDARD_ATTRIBUTES = {
  languages: { label: "Languages spoken", kind: "choices" },
  work_rights: { label: "Work authorisation for this role", kind: "boolean" },
  years_experience: { label: "Years of relevant experience", kind: "number" },
  skills: { label: "Skills", kind: "choices" },
  qualifications: { label: "Qualifications & licences", kind: "qualifications" },
  availability: { label: "Weekly availability", kind: "availability" },
  salary_expectation: { label: "Salary expectation", kind: "money" },
  location: { label: "Location", kind: "location" },
  start_date: { label: "Earliest start date", kind: "date" },
  weekly_hours: { label: "Desired weekly hours", kind: "number" },
  documents: { label: "Supporting documents", kind: "documents" },
  industry_experience: { label: "Industry experience", kind: "choices" },
  drivers_licence: { label: "Driver's licence", kind: "boolean" },
} as const satisfies Record<string, { label: string; kind: FactValue["kind"] }>;

export type StandardAttribute = keyof typeof STANDARD_ATTRIBUTES;
export type AttributeKey = StandardAttribute | `custom:${string}`;

export type Facts = Partial<Record<AttributeKey, Fact>>;

// ---------------------------------------------------------------------------
// Jobs & requirements
// ---------------------------------------------------------------------------

export type CriterionType =
  "yes_no" | "single_choice" | "multi_choice" | "numeric" | "date" | "time_range" | "weekly_availability" | "location_radius" | "text" | "qualification" | "document" | "salary_range";

export interface AvailabilitySlot {
  day: Weekday;
  start: Minutes;
  end: Minutes;
}

export type RequirementSpec =
  | { type: "yes_no"; expected: boolean }
  | { type: "single_choice"; options: string[]; accepted: string[] }
  | { type: "multi_choice"; options: string[]; accepted: string[]; minMatches: number }
  | { type: "numeric"; min?: number; max?: number; unit?: string }
  | { type: "date"; latest?: ISODate; earliest?: ISODate }
  | { type: "time_range"; slot: AvailabilitySlot }
  | { type: "weekly_availability"; slots: AvailabilitySlot[]; minSlots: number }
  | { type: "location_radius"; center: GeoPoint; radiusKm: number }
  | { type: "text"; keywords: string[] }
  | { type: "qualification"; names: string[]; mustBeCurrent: boolean; requireEvidence: boolean }
  | { type: "document"; documentType: string }
  | { type: "salary_range"; min: number; max: number; currency: string; period: PayPeriod };

export type RequirementKind = "essential" | "preferred";

export interface Requirement {
  id: ID;
  label: string;
  kind: RequirementKind;
  /** Relative weight for preferred criteria (0–100). Ignored for essential. */
  weight: number;
  attribute: AttributeKey;
  spec: RequirementSpec;
  /** Short plain-language reason shown to candidates. Must be job-related. */
  rationale?: string;
  /** How the application form asks for a custom requirement. Defaults to the label. */
  prompt?: string;
  order: number;
}

export type JobStatus = "draft" | "open" | "paused" | "closed";

export interface Job {
  id: ID;
  orgId: ID;
  slug: string;
  title: string;
  department: string;
  industry: string;
  /** One or more employment types offered for this role. */
  employmentTypes: EmploymentType[];
  positions: number;
  description: string;
  responsibilities: string[];
  location: GeoPoint & { city: string; country: string };
  arrangement: WorkArrangement;
  /** Advertised pay. Absent when the employer chose not to list pay. */
  salary?: { min: number; max: number; currency: string; period: PayPeriod };
  /** Advertised weekly hours. Absent when the employer chose not to list hours. */
  weeklyHours?: { min: number; max: number };
  contractDuration?: string;
  startDate?: ISODate;
  deadline?: ISODate;
  hiringManagerId?: ID;
  reference?: string;
  status: JobStatus;
  requirements: Requirement[];
  /** Incremented whenever requirements change; used to invalidate match results. */
  requirementsVersion: number;
  questions: ApplicationQuestion[];
  marketplaceVisible: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
  publishedAt?: ISODate;
}

// ---------------------------------------------------------------------------
// Application forms
// ---------------------------------------------------------------------------

export type QuestionType = "short_text" | "long_text" | "single_choice" | "multi_choice" | "yes_no" | "number" | "date" | "time_range" | "availability_grid" | "file";

export interface ApplicationQuestion {
  id: ID;
  label: string;
  help?: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
  /** Answer populates this candidate attribute (so requirements can evaluate it). */
  attribute?: AttributeKey;
  /** Only show when another question has a given answer. */
  showIf?: { questionId: ID; equals: string | boolean };
  /** For yes/no and time-range questions about a specific day: the answer updates that day's availability. */
  day?: Weekday;
  order: number;
}

export type AnswerValue = string | number | boolean | string[] | WeeklyAvailability | null;

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------

export type SearchStatus = "actively_looking" | "open_to_opportunities" | "not_looking" | "temporarily_unavailable";

export interface ExperienceEntry {
  id: ID;
  title: string;
  employer: string;
  industry: string;
  startDate: ISODate;
  endDate?: ISODate;
  responsibilities: string;
  achievements?: string;
  /** Skills the candidate associates with this role. Profile skills are separate. */
  skills?: string[];
  source: EvidenceSource;
  verification?: EmploymentVerification;
}

export interface EducationEntry {
  id: ID;
  school: string;
  credential: string;
  startDate?: ISODate;
  endDate?: ISODate;
  details: string;
}

export interface CandidatePreferences {
  desiredTitles: string[];
  industries: string[];
  employmentTypes: EmploymentType[];
  arrangements: WorkArrangement[];
  salary?: Money;
  weeklyHours?: { min: number; max: number };
  preferredLocations: string[];
  maxCommuteKm?: number;
  startDate?: ISODate;
  willingToRelocate: boolean;
}

export type ConsentType = "marketplace_discovery" | "application_processing" | "marketing_email" | "clarification_messages";

export interface ConsentEvent {
  id: ID;
  type: ConsentType;
  granted: boolean;
  at: ISODate;
  context: string;
}

export interface NotificationPreferences {
  inApp: boolean;
  email: boolean;
  clarificationRequests: boolean;
  invitations: boolean;
  jobRecommendations: boolean;
  maxClarificationsPerWeek: number;
}

export interface Candidate {
  id: ID;
  userId?: ID;
  fullName: string;
  preferredName: string;
  email: string;
  phone?: string;
  location: GeoPoint & { city: string; country: string };
  headline: string;
  summary: string;
  searchStatus: SearchStatus;
  experience: ExperienceEntry[];
  skills: string[];
  /** Languages they speak and how well. Only matched when a job asks for a language it genuinely needs. */
  languages?: SpokenLanguage[];
  /** Schools and qualifications shown on the profile. Not used for matching. */
  education?: EducationEntry[];
  /** Topics the candidate wants employers to see. Not used for matching. */
  interests?: string[];
  qualifications: QualificationFact[];
  yearsExperience: number;
  availability: WeeklyAvailability;
  preferences: CandidatePreferences;
  /** Yes/no answer used when a job asks about work rights. Not edited on the profile. */
  workRights?: boolean;
  /** What the candidate typed on their profile, such as a visa or citizenship. */
  workRightsText?: string;
  marketplace: {
    discoverable: boolean;
    paused: boolean;
    hiddenOrgIds: ID[];
  };
  consents: ConsentEvent[];
  notificationPrefs: NotificationPreferences;
  /** Resume kept on the profile and attached when the candidate applies. Never shown on marketplace previews. */
  resume?: ApplicationDocument;
  /**
   * Photo the candidate uploaded for their profile. Shown to them and to an
   * employer who opens their application. Never used for matching, and never
   * included on anonymous marketplace previews.
   */
  photo?: ProfilePhoto;
  /** Banner behind the profile photo. A preset or a private uploaded image. */
  cover?: ProfileCover;
  /** Employer skill confirmations. Only accepted offers are part of the shareable profile. */
  skillOffers?: SkillOffer[];
  /**
   * Identity check for this person. `verified` is written only after a live provider
   * returns a pass. A missing provider, a manual stub, or an email confirmation never sets it.
   */
  identityVerification?: {
    status: "draft" | "unavailable" | "processing" | "verified" | "unsuccessful";
    country?: string;
    /** Preference sent to the provider. It is not proof the document was accepted. */
    documentKind?: "passport" | "drivers_licence" | "government_photo_id";
    providerId?: string;
    providerRef?: string;
    consentAt?: ISODate;
    verifiedAt?: ISODate;
    note?: string;
    updatedAt: ISODate;
  };
  profileUpdatedAt: ISODate;
  availabilityUpdatedAt: ISODate;
  salaryUpdatedAt: ISODate;
  createdAt: ISODate;
  /** Lightweight applicant created from an import or high-volume form, with no reusable profile. */
  applicantOnly: boolean;
  isDemo: boolean;
}

// ---------------------------------------------------------------------------
// Applications & pipeline
// ---------------------------------------------------------------------------

export type PipelineStage = "applied" | "screening" | "clarification" | "ready_for_review" | "shortlisted" | "interview" | "offer" | "hired" | "closed";

export interface PipelineStageDef {
  id: PipelineStage;
  label: string;
  /** Moving into these stages requires recruiter-level permission. */
  sensitive: boolean;
}

export type ApplicationSource = "hosted_form" | "csv_import" | "marketplace_invite" | "seek" | "indeed" | "linkedin" | "referral" | "website" | "qr_code" | "auto_apply_policy";

export interface StageChange {
  from: PipelineStage | null;
  to: PipelineStage;
  at: ISODate;
  by: ID | "system";
  note?: string;
}

export interface RecruiterNote {
  id: ID;
  authorId: ID;
  body: string;
  at: ISODate;
}

export interface MatchOverride {
  decision: "advance" | "hold" | "not_progressing";
  reason: string;
  by: ID;
  at: ISODate;
}

export interface ProfilePhoto {
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
  uploadedAt: ISODate;
  /** Storage key in a private bucket. Never a public URL. */
  storageKey: string;
}

export interface ApplicationDocument {
  id: ID;
  kind: "resume" | "certificate" | "other";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: ISODate;
  /** Storage key in a private bucket. Never a public URL. */
  storageKey: string;
}

export interface Application {
  id: ID;
  orgId: ID;
  jobId: ID;
  candidateId: ID;
  source: ApplicationSource;
  stage: PipelineStage;
  stageHistory: StageChange[];
  facts: Facts;
  answers: Record<ID, AnswerValue>;
  documents: ApplicationDocument[];
  notes: RecruiterNote[];
  assignedRecruiterId?: ID;
  override?: MatchOverride;
  markedForReview: boolean;
  appliedAt: ISODate;
  updatedAt: ISODate;
  firstReviewedAt?: ISODate;
  importJobId?: ID;
}

// ---------------------------------------------------------------------------
// Matching results
// ---------------------------------------------------------------------------

export type CriterionStatus = "met" | "partial" | "not_met" | "unknown" | "needs_review";

export interface MissingInfo {
  requirementId: ID;
  attribute: AttributeKey;
  question: string;
  reason: string;
  answerType: ClarificationAnswerType;
  options?: string[];
  /** For availability questions: the exact slot being asked about. */
  slot?: AvailabilitySlot;
}

export interface CriterionResult {
  requirementId: ID;
  label: string;
  kind: RequirementKind;
  weight: number;
  status: CriterionStatus;
  /** 0–1 contribution for preferred criteria. */
  score: number;
  /** Preferred criterion already met by a verified skill or qualification. Does not change essential outcome. */
  verified?: boolean;
  explanation: string;
  evidence?: { source: EvidenceSource; detail: string };
  missing: MissingInfo[];
  compromise?: string;
}

export type EssentialOutcome = "meets" | "does_not_meet" | "insufficient_info" | "needs_review";

export interface MatchResult {
  applicationId: ID;
  jobId: ID;
  requirementsVersion: number;
  essential: EssentialOutcome;
  /** 0–100, only over preferred criteria selected for the job. Null if none. */
  preferenceScore: number | null;
  /** Share (0–1) of preferred weight backed by known information. */
  preferenceCoverage: number;
  criteria: CriterionResult[];
  missing: MissingInfo[];
  compromises: string[];
  summary: string;
  computedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Clarifications
// ---------------------------------------------------------------------------

export type ClarificationAnswerType = "yes_no" | "number" | "date" | "text" | "choice" | "money";

export interface ClarificationRequest {
  id: ID;
  orgId: ID;
  jobId: ID;
  applicationId: ID;
  candidateId: ID;
  requirementId: ID;
  attribute: AttributeKey;
  question: string;
  reason: string;
  answerType: ClarificationAnswerType;
  options?: string[];
  slot?: AvailabilitySlot;
  status: "pending" | "answered" | "expired" | "cancelled" | "declined";
  createdBy: ID | "autopilot";
  createdAt: ISODate;
  dueAt: ISODate;
  remindersSent: number;
  lastReminderAt?: ISODate;
  response?: { value: string | number | boolean; answeredAt: ISODate };
  outcomeChange?: { before: EssentialOutcome; after: EssentialOutcome };
}

// ---------------------------------------------------------------------------
// Hiring
// ---------------------------------------------------------------------------

export interface Shortlist {
  id: ID;
  orgId: ID;
  jobId?: ID;
  name: string;
  applicationIds: ID[];
  createdBy: ID;
  createdAt: ISODate;
}

export interface SavedFilter {
  id: ID;
  orgId: ID;
  userId: ID;
  name: string;
  query: string;
  createdAt: ISODate;
}

export type InterviewFormat = "video" | "phone" | "onsite";
export type InterviewStatus = "proposed" | "confirmed" | "reschedule_requested" | "completed" | "cancelled";

export interface InterviewFeedback {
  id: ID;
  authorId: ID;
  recommendation: "strong_yes" | "yes" | "no" | "strong_no";
  notes: string;
  at: ISODate;
}

export interface Interview {
  id: ID;
  orgId: ID;
  jobId: ID;
  applicationId: ID;
  candidateId: ID;
  scheduledAt: ISODate;
  durationMinutes: number;
  timezone: string;
  format: InterviewFormat;
  locationOrLink: string;
  interviewerIds: ID[];
  status: InterviewStatus;
  feedback: InterviewFeedback[];
  /** External calendar sync state. Always "not_connected" until an adapter exists. */
  calendarSync: "not_connected" | "synced" | "failed";
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface TalentPool {
  id: ID;
  orgId: ID;
  name: string;
  description: string;
  candidateIds: ID[];
  createdBy: ID;
  createdAt: ISODate;
}

export interface CandidateInvitation {
  id: ID;
  orgId: ID;
  jobId: ID;
  candidateId: ID;
  message: string;
  status: "pending" | "accepted" | "declined" | "info_requested" | "expired";
  sentBy: ID;
  sentAt: ISODate;
  respondedAt?: ISODate;
  candidateMessage?: string;
}

// ---------------------------------------------------------------------------
// What-if scenarios
// ---------------------------------------------------------------------------

export interface HiringScenario {
  id: ID;
  orgId: ID;
  jobId: ID;
  name: string;
  /** Full replacement requirement list. Never applied to the job automatically. */
  requirements: Requirement[];
  baseRequirementsVersion: number;
  createdBy: ID;
  createdAt: ISODate;
  appliedAt?: ISODate;
}

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export type PlanId = "free" | "growth" | "business" | "enterprise";

export type FeatureKey =
  | "matching_explanations"
  | "clarification_autopilot"
  | "saved_shortlists"
  | "basic_analytics"
  | "advanced_analytics"
  | "what_if_simulator"
  | "team_collaboration"
  | "marketplace_discovery"
  | "csv_import"
  | "advanced_permissions";

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  priceMonthly: number | null;
  currency: string;
  limits: { activeJobs: number | null; applicationsPerMonth: number | null; seats: number | null };
  features: FeatureKey[];
  highlights: string[];
  stripePriceEnv?: string;
}

export interface Subscription {
  id: ID;
  orgId: ID;
  planId: PlanId;
  status: "trialing" | "active" | "past_due" | "canceled";
  provider: "mock" | "stripe";
  currentPeriodStart: ISODate;
  currentPeriodEnd: ISODate;
  cancelAtPeriodEnd: boolean;
  trialEndsAt?: ISODate;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
}

export interface UsageEvent {
  id: ID;
  orgId: ID;
  kind: "application_processed" | "matching_run" | "clarification_sent" | "ai_extraction";
  quantity: number;
  at: ISODate;
}

export interface Invoice {
  id: ID;
  orgId: ID;
  amount: number;
  currency: string;
  status: "paid" | "open" | "void";
  periodLabel: string;
  issuedAt: ISODate;
  provider: "mock" | "stripe";
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export interface ChatMessage {
  id: ID;
  senderUserId: ID;
  body: string;
  at: ISODate;
  editedAt?: ISODate;
  /** Set when the sender unsends. The body and attachments are cleared. */
  unsentAt?: ISODate;
  pinned?: boolean;
  forwarded?: boolean;
  replyToId?: ID;
  /** Client op id for idempotent retries (hiring chat). */
  clientId?: string;
  reactions?: { userId: ID; emoji: "👍" | "❤️" }[];
  attachments?: { id: ID; fileName: string; mimeType: string; sizeBytes: number; storageKey: string; kind: "image" | "file" }[];
}

/** One room per employer organisation and candidate. */
export interface Conversation {
  id: ID;
  orgId: ID;
  candidateId: ID;
  messages: ChatMessage[];
  createdAt: ISODate;
  updatedAt: ISODate;
  /** Candidate starred this thread for quick access. */
  candidateStarred?: boolean;
  /** Employer organisation starred this thread. */
  employerStarred?: boolean;
  /** When the candidate last opened this chat (drives unread). */
  candidateLastReadAt?: ISODate;
  /** When an employer last opened this chat. */
  employerLastReadAt?: ISODate;
}

export type NotificationKind =
  | "clarification_request"
  | "clarification_answered"
  | "status_change"
  | "interview"
  | "invitation"
  | "system"
  | "match_update"
  | "message"
  /** Workplace: shift proposed, changed, or cancelled. */
  | "shift"
  /** Workplace: roster published or updated. */
  | "roster"
  /** Workplace: timesheet / pay-run updates. */
  | "payroll"
  /** Workplace: contract, onboarding, activation. */
  | "employment";

/**
 * Inbox section for split notification tabs.
 * Candidates: job_search | my_job. Employers: hiring | workplace.
 */
export type NotificationSection = "job_search" | "my_job" | "hiring" | "workplace";

export interface Notification {
  id: ID;
  userId: ID;
  kind: NotificationKind;
  title: string;
  body: string;
  href?: string;
  /** Pins the notification to a section tab when set. */
  section?: NotificationSection;
  /** Employer should act (approve leave, confirm shift, etc.). Sorted first in the inbox. */
  actionRequired?: boolean;
  /**
   * Groups action-required alerts for one underlying request (leave/swap/…).
   * Cleared when the source resolves — does not invent delivery.
   */
  sourceKey?: string;
  /** Stable write key so retries do not create duplicate inbox rows. */
  idempotencyKey?: string;
  orgId?: ID;
  readAt?: ISODate;
  createdAt: ISODate;
}

export interface AuditLog {
  id: ID;
  orgId?: ID;
  actorId: ID | "system";
  action: string;
  targetType: string;
  targetId: ID;
  detail?: string;
  at: ISODate;
}

export interface DataAccessLog {
  id: ID;
  orgId: ID;
  actorId: ID;
  candidateId: ID;
  purpose: "marketplace_profile_view" | "application_review" | "export";
  at: ISODate;
}

export interface ImportJob {
  id: ID;
  orgId: ID;
  jobId: ID;
  fileName: string;
  status: "completed" | "completed_with_errors" | "failed";
  totalRows: number;
  importedRows: number;
  duplicateRows: number;
  errorRows: number;
  errors: { row: number; message: string }[];
  createdBy: ID;
  createdAt: ISODate;
}

export interface MatchingRun {
  id: ID;
  orgId: ID;
  jobId: ID;
  requirementsVersion: number;
  trigger: "requirements_changed" | "manual" | "clarification_answered" | "import" | "initial";
  applicationsEvaluated: number;
  durationMs: number;
  counts: Record<EssentialOutcome, number>;
  at: ISODate;
}

export interface SupportIssue {
  id: ID;
  orgId?: ID;
  subject: string;
  status: "open" | "resolved";
  kind: "support" | "abuse_report";
  createdAt: ISODate;
}
