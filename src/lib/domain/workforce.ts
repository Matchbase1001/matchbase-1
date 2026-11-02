import type { EmploymentType, ID, ISODate, QualificationFact, WeeklyAvailability } from "./types";

/**
 * Workforce, recruitment-handoff, employment and native-payroll domain types.
 * Candidate, employer OrgMember, User and Employee are distinct identities,
 * linked explicitly. Employee never grants employer app access.
 */

export type EmployeeStatus = "pending" | "onboarding" | "active" | "inactive" | "ended";

export interface Employee {
  id: ID;
  orgId: ID;
  userId?: ID;
  candidateId?: ID;
  /** Set when created from an accepted offer; idempotency anchor (one employee per offer). */
  sourceOfferId?: ID;
  sourceApplicationId?: ID;
  /** Set when created by accepting an employment invitation; idempotency anchor (one employee per invitation). */
  sourceInvitationId?: ID;
  fullName: string;
  email: string;
  /** My Team list: user vs admin badge; archived comes from status ended/inactive. */
  teamAccess?: "user" | "admin";
  /** When promoted to My Team Admin, previous OrgMember permissionSetId (restored on demotion). */
  oversightPreviousPermissionSetId?: string;
  /** 4-digit kiosk / passcode display for My Team (demo). */
  kioskCode?: string;
  /** Last app/kiosk login for My Team list (demo). */
  lastLoginAt?: ISODate;
  /** Who added this employee (display name on My Team). */
  addedByName?: string;
  /** Xero-style personal details (optional; never stores TFN/bank secrets). */
  title?: string;
  middleName?: string;
  dateOfBirth?: ISODate;
  gender?: string;
  mobile?: string;
  phone?: string;
  address?: string;
  inviteToSelfService?: boolean;
  emergencyContact?: { name?: string; relationship?: string; phone?: string; email?: string };
  /** Payroll admin notes on this People card (demo; not candidate-visible). */
  payrollNotes?: { id: ID; body: string; authorName: string; createdAt: ISODate }[];
  /** Display-only file labels (demo; no binary storage). */
  payrollFiles?: { id: ID; name: string; uploadedAt: ISODate }[];
  openingBalancesStartDate?: ISODate;
  workplaceIds: ID[];
  roleTitle: string;
  skills: string[];
  qualifications: QualificationFact[];
  employmentTypes: EmploymentType[];
  startDate: ISODate;
  endDate?: ISODate;
  /** STP-style termination reason when employment ended. */
  terminationReason?:
    | "voluntary_cessation"
    | "ill_health"
    | "deceased"
    | "redundancy"
    | "dismissal"
    | "contract_cessation"
    | "transfer";
  /** Reviewed employment-terms hourly rate (cents). Payroll never falls back to a shared invented rate when this is set. */
  hourlyRateCents?: number;
  status: EmployeeStatus;
  availability?: WeeklyAvailability;
  leave: LeaveRecord[];
  maxWeeklyHours?: number;
  /** Effective-dated employment conditions used by the roster builder. Hard constraints are enforced; targets are preferences. */
  conditions?: EmploymentConditions;
  /** False/absent means hours/rest compliance is unverified, never assumed compliant. */
  rulesVerified?: boolean;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface EmploymentConditions {
  effectiveFrom: ISODate;
  effectiveTo?: ISODate;
  /** Contracted minimum hours per week (hard obligation — shortfalls are surfaced, never silently rostered away). */
  contractedMinHoursPerWeek?: number;
  /** Target hours per week (preference, used to order draft proposals). */
  targetHoursPerWeek?: number;
  /** Extra hours the employee wants beyond target (preference; private to this employment). */
  desiredExtraHoursPerWeek?: number;
  /** Minimum rest hours between shifts (hard when set). */
  minRestHoursBetweenShifts?: number;
  /** Agreed part-time pattern: weekdays (0=Mon..6=Sun) the employee is contracted to be available. */
  agreedPatternWeekdays?: number[];
}

export type LeaveKind = "annual" | "sick" | "carers" | "unpaid" | "other" | "leave" | "unavailable";

export interface LeaveRecord {
  id: ID;
  employeeId: ID;
  kind: LeaveKind;
  /** Instants (ISO timestamps). Partial days are start/end times, not whole-day flags. */
  startsAt: ISODate;
  endsAt: ISODate;
  status: "pending" | "approved" | "declined";
  note?: string;
  /** True when this reports an unexpected absence (sick/carer's) rather than requesting future leave. Handling differs; neither invents a paid balance. */
  reportedAbsence?: boolean;
  decidedBy?: ID;
}

export type ExtraHoursStatus = "pending" | "approved" | "declined" | "withdrawn" | "expired";

export type EmploymentInvitationStatus = "pending" | "accepted" | "declined" | "expired" | "withdrawn";

/**
 * An employer's invitation for a candidate to JOIN the company (distinct from
 * a marketplace invite-to-apply). Opening/clicking never grants access:
 * only an explicit, still-valid acceptance creates the employment record
 * (in onboarding state — roster/payroll readiness remain separate steps).
 */
export interface EmploymentInvitation {
  id: ID;
  orgId: ID;
  candidateId: ID;
  /** Optional position this invitation relates to. */
  jobId?: ID;
  roleTitle: string;
  message: string;
  status: EmploymentInvitationStatus;
  sentBy: ID;
  createdAt: ISODate;
  /** When omitted, the invitation does not expire on its own. */
  expiresAt?: ISODate;
  respondedAt?: ISODate;
  /** Employment created on acceptance (exactly one per invitation). */
  employmentId?: ID;
  version: number;
}

/** An employee asking for more work. A request never assigns anything by itself. */
export interface ExtraHoursRequest {
  id: ID;
  orgId: ID;
  employeeId: ID;
  shiftId: ID;
  status: ExtraHoursStatus;
  note?: string;
  decidedBy?: ID;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type ShiftStatus = "draft" | "published" | "cancelled" | "completed";

export interface ShiftBreak {
  startsAt: ISODate;
  endsAt: ISODate;
  paid: boolean;
}

export interface ShiftDemand {
  id: ID;
  orgId: ID;
  workplaceId: ID;
  workplaceLabel: string;
  roleTitle: string;
  /** Structured requirements; preferredSkills must never become mandatory silently. */
  requiredSkills: string[];
  preferredSkills: string[];
  requiredQualifications: string[];
  /** Instants; workplace timezone interprets display. Half-open [startsAt, endsAt). */
  startsAt: ISODate;
  endsAt: ISODate;
  timezone: string;
  requiredHeadcount: number;
  breaks: ShiftBreak[];
  status: ShiftStatus;
  revision: number;
  createdBy: ID;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type AssignmentStatus = "proposed" | "accepted" | "confirmed" | "declined" | "withdrawn";

export interface ShiftAssignment {
  id: ID;
  orgId: ID;
  shiftId: ID;
  employeeId: ID;
  startsAt: ISODate;
  endsAt: ISODate;
  status: AssignmentStatus;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface CoverageSegment {
  startsAt: ISODate;
  endsAt: ISODate;
  required: number;
  assigned: number;
  missing: number;
}

export type RecruitmentRequestStatus = "draft" | "submitted" | "approved" | "rejected" | "recruiting" | "filled" | "closed" | "cancelled";

export interface RecruitmentRequest {
  id: ID;
  orgId: ID;
  gapShiftIds: ID[];
  workplaceId: ID;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: ISODate;
  endsAt: ISODate;
  timezone: string;
  requiredHeadcount: number;
  employmentTypes: EmploymentType[];
  intendedStartDate: ISODate;
  budgetCents?: number;
  internalReviewSummary: string;
  justification: string;
  status: RecruitmentRequestStatus;
  submittedBy: ID;
  approvedBy?: ID;
  /** True only via the explicitly configured, audited owner exception. */
  sameApproverException?: boolean;
  jobId?: ID;
  /** ALL uncovered intervals captured at creation (never just the first segment). */
  gapIntervals?: CoverageSegment[];
  idempotencyKey: string;
  revisions: { at: ISODate; by: ID; note: string }[];
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type OfferStatus = "draft" | "issued" | "accepted" | "declined" | "withdrawn" | "expired";

export interface Offer {
  id: ID;
  orgId: ID;
  applicationId: ID;
  jobId: ID;
  requestId?: ID;
  revision: number;
  status: OfferStatus;
  roleTitle: string;
  workplaceLabel: string;
  employmentTypes: EmploymentType[];
  startDate: ISODate;
  hoursPerWeek: number;
  /** Synthetic/demo pay indication in cents; not a contract or payroll rate approval. */
  payRateCents?: number;
  expiresAt: ISODate;
  issuedBy: ID;
  respondedAt?: ISODate;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type ContractStatus = "draft" | "issued" | "signed" | "declined" | "revoked";

export interface ContractSignature {
  signerName: string;
  signerRole: "employee" | "employer";
  consent: boolean;
  signedAt: ISODate;
  contentHash: string;
  /** Synthetic demo signing only; live signing stays disabled until verified. */
  synthetic: boolean;
}

export interface Contract {
  id: ID;
  orgId: ID;
  offerId: ID;
  offerRevision: number;
  employeeId?: ID;
  templateId: string;
  templateVersion: number;
  /** drafted = unreviewed wording; reviewed = recorded reviewer signoff (still not legal advice). */
  templateStatus: "drafted" | "reviewed";
  legalEntity: string;
  content: string;
  contentHash: string;
  status: ContractStatus;
  signatures: ContractSignature[];
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type OnboardingTaskStatus = "not_started" | "submitted" | "needs_changes" | "reviewed" | "blocked";

export interface OnboardingTask {
  id: ID;
  orgId: ID;
  employeeId: ID;
  kind: "identity_contact" | "emergency_contact" | "work_rights" | "credentials" | "employment_terms" | "payroll_setup";
  label: string;
  status: OnboardingTaskStatus;
  provenance: string;
  updatedAt: ISODate;
}

export type PayrollDataStatus = "missing" | "provided_synthetic" | "verified";

/** Masked/status-only payroll profile. Never store TFN, bank account or super member numbers here (demo store is plaintext). */
export interface PayrollProfile {
  id: ID;
  orgId: ID;
  employeeId: ID;
  taxDeclarationStatus: PayrollDataStatus;
  bankStatus: PayrollDataStatus;
  superStatus: PayrollDataStatus;
  classification?: string;
  payScheduleId?: string;
  /** Bank identifier masked, e.g. "BSB •••-123" — display only. */
  bankMasked?: string;
  /** Display-only payroll setup fields (no TFN / full account numbers). */
  incomeType?: string;
  employmentBasis?: string;
  ordinaryEarningsRate?: string;
  residencyStatus?: "australian" | "foreign";
  taxScaleType?: string;
  superFundLabel?: string;
  bankStatementText?: string;
  bankAccountName?: string;
  updatedAt: ISODate;
  version: number;
}

export interface PaySchedule {
  id: ID;
  orgId: ID;
  label: string;
  frequency: "weekly" | "fortnightly" | "monthly";
  payDay: string;
}

export type RulePackStatus = "synthetic" | "reviewed";

export interface RulePack {
  id: string;
  label: string;
  status: RulePackStatus;
  effectiveFrom: ISODate;
  effectiveTo?: ISODate;
  currency: "AUD";
  baseHourlyCents: number;
  /** Basis points multipliers by local weekday (mon..sun), 10000 = 1.00×. */
  penaltyBpsByWeekday: number[];
  weeklyOrdinaryMinutes: number;
  overtimeMultiplierBps: number;
  /** Synthetic flat withholding / super for demonstration only. */
  withholdingBps: number;
  superBps: number;
  provenance: string;
  reviewedBy?: string;
}

export interface PayrollReadinessSnapshot {
  employeeId: ID;
  fingerprint: string;
  onboardingComplete: boolean;
  payrollProfileComplete: boolean;
  calculationsSupported: boolean;
  complianceReviewed: boolean;
  handoffAccepted: boolean;
  payRunEligible: boolean;
  blockers: { code: string; message: string; owner: string }[];
  warnings: { code: string; message: string }[];
  computedAt: ISODate;
}

export type TimesheetStatus = "draft" | "submitted" | "approved" | "returned";

/** How hours entered payroll. Roster-sourced entries are the system of record for scheduled work. */
export type TimesheetSource = "roster" | "manual";

export interface Timesheet {
  id: ID;
  orgId: ID;
  employeeId: ID;
  shiftId?: ID;
  /** Confirmed ShiftAssignment that produced this entry (roster → payroll). */
  assignmentId?: ID;
  /** roster = auto from confirmed assignment; manual = employee/manager form (exceptions / unrostered). */
  source?: TimesheetSource;
  /** Xero-style earnings rate label (Ordinary hours, Saturday, Part Time After 6pm, …). */
  earningsRate?: string;
  workplaceLabel: string;
  roleTitle: string;
  timezone: string;
  startsAt: ISODate;
  endsAt: ISODate;
  breaks: ShiftBreak[];
  status: TimesheetStatus;
  revision: number;
  submittedBy: ID;
  approvedBy?: ID;
  returnReason?: string;
  /** Unpaid-break total when only minutes are known; no break position is invented. */
  unpaidBreakMinutes?: number;
  /** True when no confirmed roster assignment covers this entry; needs review. */
  unrostered?: boolean;
  /** Draft pay-run reservation. Consumption happens only on finalise. */
  reservedByPayRunId?: ID;
  consumedByPayRunId?: ID;
  /** Linked correction: this entry corrects an earlier (possibly consumed) entry instead of duplicating the same work. */
  correctsTimesheetId?: ID;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface PayLine {
  code: string;
  label: string;
  kind: "earning" | "deduction" | "tax" | "super" | "leave";
  minutes?: number;
  amountCents: number;
}

export type PayRunStatus = "draft" | "calculated" | "approved" | "finalised" | "reversed" | "cancelled" | "needs_recalculation";

/** Demo Automatic Super lodging state (separate from wage finalisation). */
export type SuperPaymentStatus = "unpaid" | "awaiting_code" | "paid";

export interface SuperPaymentState {
  status: SuperPaymentStatus;
  channel?: "sms" | "email";
  /** Demo-only authorisation code. Never a live OTP provider. */
  demoCode?: string;
  codeSentAt?: ISODate;
  submittedAt?: ISODate;
  paidAt?: ISODate;
  maskedDestination?: string;
  rejectedAt?: ISODate;
}

export interface PayRun {
  id: ID;
  orgId: ID;
  payScheduleId?: ID;
  periodStartsAt: ISODate;
  periodEndsAt: ISODate;
  payDate: ISODate;
  status: PayRunStatus;
  synthetic: boolean;
  rulePackId: string;
  inputSnapshot: { timesheetId: string; revision: number }[];
  /** Readiness fingerprints per employee at preparation time. Any changed rate/classification/rule/profile input invalidates approval. */
  inputFingerprints?: Record<string, string>;
  linesByEmployee: { employeeId: ID; lines: PayLine[]; grossCents: number; taxCents: number; superCents: number; netCents: number }[];
  totals: { grossCents: number; taxCents: number; superCents: number; netCents: number };
  approvedBy?: ID;
  createdBy?: ID;
  /** Automatic Superannuation payment / authorisation progress for this run's super cents. */
  superPayment?: SuperPaymentState;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface Payslip {
  id: ID;
  orgId: ID;
  payRunId: ID;
  employeeId: ID;
  synthetic: boolean;
  lines: PayLine[];
  grossCents: number;
  taxCents: number;
  superCents: number;
  netCents: number;
  createdAt: ISODate;
}

export interface AbaExport {
  id: ID;
  orgId: ID;
  payRunId: ID;
  contentHash: string;
  totalCents: number;
  recordCount: number;
  actorId: ID;
  createdAt: ISODate;
  downloads: { at: ISODate; by: ID }[];
  /** Export never implies payment; external status is tracked separately. */
  externalStatus: "exported" | "uploaded_processing" | "confirmed_paid" | "rejected" | "reconciled";
}

/** Idempotent native payroll handoff acknowledgement for one readiness fingerprint. */
export interface PayrollHandoff {
  id: ID;
  orgId: ID;
  employeeId: ID;
  fingerprint: string;
  acceptedBy: ID;
  acceptedAt: ISODate;
}

/**
 * Workplace team conversation. Authorisation comes from active employment /
 * org membership — never from candidate/application access. Direct rooms are
 * private to their two members; managers do not read coworker DMs by default.
 */
export interface TeamConversation {
  id: ID;
  orgId: ID;
  kind: "direct" | "workplace";
  /** Workplace rooms: the workplace this room belongs to. */
  workplaceId?: ID;
  title?: string;
  memberUserIds: ID[];
  messages: {
    id: ID;
    senderUserId: ID;
    body: string;
    at: ISODate;
    clientId?: string;
    editedAt?: ISODate;
    unsentAt?: ISODate;
    pinned?: boolean;
    forwarded?: boolean;
    replyToId?: ID;
    reactions?: { userId: ID; emoji: "👍" | "❤️" }[];
    attachments?: { id: ID; fileName: string; mimeType: string; sizeBytes: number; storageKey: string; kind: "image" | "file" }[];
  }[];
  lastReadBy: Record<string, ISODate>;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/**
 * Candidate-owned personal entitlement (e.g. a future Matchbase Plus).
 * Created only by server-side billing/grant flows — a client-supplied flag
 * is never trusted. Organisation subscriptions are a separate concept.
 */
export interface UserEntitlement {
  id: ID;
  userId: ID;
  kind: "plus";
  status: "active" | "cancelled" | "expired" | "refunded";
  startsAt: ISODate;
  endsAt?: ISODate;
  source: "stripe" | "manual_grant" | "trial";
  createdAt: ISODate;
}

/**
 * Candidate-authorised application policy (Matchbase Plus assistant).
 * The threshold is a FIT INDEX, never a hiring probability. Discovery opt-in
 * is not application consent; auto-submit needs its own explicit authorisation.
 */
export interface AutoApplyPolicy {
  id: ID;
  candidateId: ID;
  version: number;
  enabled: boolean;
  /** Separate explicit consent to submit without per-job review. */
  autoSubmitAuthorised: boolean;
  /** Minimum fit index 0–100 (canonical integer score model v1). */
  threshold: number;
  roleKeywords: string[];
  minHourlyCents?: number;
  suburbs: string[];
  employmentTypes: string[];
  blockedOrgIds: ID[];
  dailyCap: number;
  weeklyCap: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface AutoApplyQueueItem {
  id: ID;
  policyId: ID;
  policyVersion: number;
  candidateId: ID;
  jobId: ID;
  fitScore: number | null;
  decision: "queued" | "needs_review" | "submitted" | "skipped";
  reasons: string[];
  applicationId?: ID;
  createdAt: ISODate;
}

export interface OutboxEvent {
  id: ID;
  orgId: ID;
  type: string;
  summary: string;
  /** Email is not configured; never claim sent. */
  delivery: "in_app_only" | "blocked_no_provider";
  attempts: number;
  createdAt: ISODate;
}
