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
  /** Accepted offer revision that seeded this employment (provenance; never rewrite the offer). */
  sourceOfferRevision?: number;
  sourceApplicationId?: ID;
  /** Set when created by accepting an employment invitation; idempotency anchor (one employee per invitation). */
  sourceInvitationId?: ID;
  fullName: string;
  email: string;
  /** My Team list: user vs admin access badge; Former directory comes from status ended/inactive. */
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
  /** This person's ID in outside payroll systems (Xero EmployeeID, Employment Hero external ID, MYOB card ID). */
  payrollIds?: Partial<Record<"xero" | "employment_hero" | "myob" | "generic", string>>;
  /** Imported record waiting to be linked to the account that signs in with `email`. */
  claimByEmail?: boolean;
  startDate: ISODate;
  endDate?: ISODate;
  /** STP-style termination reason when employment ended. */
  terminationReason?: "voluntary_cessation" | "ill_health" | "deceased" | "redundancy" | "dismissal" | "contract_cessation" | "transfer";
  /** Reviewed employment-terms hourly rate (cents). Payroll never falls back to a shared invented rate when this is set. */
  hourlyRateCents?: number;
  /**
   * Explicit pay arrangement. Required for salaried inclusion without timesheets.
   * Never infer "salaried" solely from a missing hourly rate.
   */
  payArrangement?: "hourly" | "salaried" | "salary_and_overtime";
  /** Weekly salary cents when payArrangement is salaried / salary_and_overtime. */
  salaryCentsWeekly?: number;
  status: EmployeeStatus;
  /** Workplace schedule for this employment only. Never the Hiring profile, and never shared with another employer. */
  availability?: WeeklyAvailability;
  /** Set when the employee submits this workplace schedule. Absent plus a schedule means a legacy record that already counts as submitted. */
  availabilitySubmittedAt?: ISODate;
  leave: LeaveRecord[];
  /**
   * Employer-assigned leave hours. Remaining is this figure minus pending and
   * approved requests. Absent means no hours are assigned. This is not an accrual.
   */
  leaveBalances?: {
    annualHours?: number;
    /** Sick leave and carer's leave share this balance. */
    personalHours?: number;
  };
  maxWeeklyHours?: number;
  /** Effective-dated employment conditions used by the roster builder. Hard constraints are enforced; targets are preferences. */
  conditions?: EmploymentConditions;
  /**
   * Employer-confirmed instrument. Never inferred from industry or job title.
   * Unknown coverage stays unresolved.
   */
  instrumentConfirmation?: InstrumentConfirmation;
  /** How pay relates to the supported minimum. Absent means the rate is not derived from an award. */
  contractPolicy?: ContractPolicy;
  /** Approved classification and pay changes. Historical payslips are not rewritten from this list. */
  classificationChanges?: ClassificationChange[];
  /** False/absent means hours/rest compliance is unverified, never assumed compliant. */
  rulesVerified?: boolean;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type InstrumentKind = "modern_award" | "enterprise_agreement" | "other" | "unresolved";

export type InstrumentEmploymentCategory = "full_time" | "part_time" | "casual" | "apprentice" | "trainee" | "junior";

export type InstrumentReviewStatus = "unconfirmed" | "confirmed" | "review_required";

/** What the employer confirmed. A job title is not a coverage decision. */
export interface InstrumentConfirmation {
  kind: InstrumentKind;
  /** Only MA000004 is interpreted. Other codes stay unresolved. */
  awardCode?: "MA000004";
  classificationId?: string;
  employmentCategory?: InstrumentEmploymentCategory;
  /** Award-defined shiftwork. The ordinary retail break table does not apply. */
  shiftwork?: boolean;
  /** Date the confirmation takes effect (YYYY-MM-DD). Not the publication timestamp. */
  effectiveFrom: string;
  reviewStatus: InstrumentReviewStatus;
  supportingNotes?: string;
  confirmedAt?: string;
  confirmedBy?: string;
}

export type ContractPolicyKind = "award_minimum" | "fixed_agreed" | "minimum_plus_cents" | "minimum_plus_percent";

/**
 * How the contractual hourly rate relates to the supported minimum.
 * A fixed agreed rate is the rate to pay. Casual loading is not added to it again.
 */
export interface ContractPolicy {
  kind: ContractPolicyKind;
  agreedHourlyCents?: number;
  extraCents?: number;
  /** Percentage points in basis points. 1000 = 10%. Applied to the ordinary minimum before casual loading. */
  extraPercentBps?: number;
}

export interface ClassificationChange {
  id: ID;
  idempotencyKey: string;
  effectiveFrom: string;
  classificationId: string;
  employmentCategory: InstrumentEmploymentCategory;
  shiftwork: boolean;
  policy: ContractPolicy;
  /** Present when this row schedules a whole arrangement, including the first future one. */
  instrumentKind?: InstrumentKind;
  awardCode?: "MA000004";
  /** Recorded when requested. The higher-duties rate is not calculated. */
  temporaryHigherDuties?: boolean;
  reason: string;
  status: "approved";
  createdAt: ISODate;
  createdBy: ID;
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
  status: "pending" | "approved" | "declined" | "withdrawn";
  /** Employee/applicant note — never treat as the manager decision reason. */
  note?: string;
  /** Manager decision note when approved/declined (optional; do not invent on migration). */
  decisionReason?: string;
  /** True when this reports an unexpected absence (sick/carer's) rather than requesting future leave. */
  reportedAbsence?: boolean;
  /** Hours held against the assigned balance. Pending and approved rows count. Older rows may omit this. */
  hours?: number;
  decidedBy?: ID;
  /** When the request was submitted. Optional on legacy rows — do not invent during migration. */
  createdAt?: ISODate;
  /** When a manager decided. Optional on legacy rows — do not invent during migration. */
  decidedAt?: ISODate;
  /** Last mutation time when known. Optional on legacy rows. */
  updatedAt?: ISODate;
}

export type ExtraHoursStatus = "pending" | "approved" | "declined" | "withdrawn" | "expired";

export type EmploymentInvitationStatus = "pending" | "accepted" | "declined" | "expired" | "withdrawn";

/** Email / provider delivery for an employment invitation — never invent "sent". */
export type InvitationDeliveryStatus = "queued" | "accepted_by_provider" | "failed" | "not_configured";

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
  /** Workspace the person joins. Required for new invites. */
  workplaceId?: ID;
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
  /** Provider delivery — independent of invitation lifecycle status. */
  deliveryStatus?: InvitationDeliveryStatus;
  lastDeliveryAttemptAt?: ISODate;
  deliveryError?: string;
  version: number;
}

export type WorkspaceInviteStatus = "pending" | "accepted" | "declined" | "joined" | "withdrawn" | "expired";

/**
 * One-time Matchbase Teams invite for one workspace.
 * Opening the link grants nothing. Accept records intent; Join creates employment and uses up the link.
 */
export interface WorkspaceInvite {
  id: ID;
  orgId: ID;
  workplaceId: ID;
  token: string;
  roleTitle: string;
  message: string;
  status: WorkspaceInviteStatus;
  sentBy: ID;
  createdAt: ISODate;
  expiresAt?: ISODate;
  acceptedAt?: ISODate;
  acceptedUserId?: ID;
  declinedAt?: ISODate;
  joinedAt?: ISODate;
  employmentId?: ID;
  version: number;
  orgName?: string;
  workplaceLabel?: string;
}

export type AvailabilityRequestStatus = "pending" | "completed" | "cancelled";

/** One employer asking one employment for its own schedule. Not a Hiring-profile request. */
export interface AvailabilityRequest {
  id: ID;
  orgId: ID;
  employmentId: ID;
  requestedBy: ID;
  status: AvailabilityRequestStatus;
  createdAt: ISODate;
  completedAt?: ISODate;
  cancelledAt?: ISODate;
}

/** Guided offboarding checklist steps (order matters for the wizard). */
export const OFFBOARDING_STEP_KEYS = ["effectiveEndDate", "reason", "futureShifts", "pendingRequests", "outstandingTime", "documents", "finalPayReview", "accessRevocation"] as const;

export type OffboardingStepKey = (typeof OFFBOARDING_STEP_KEYS)[number];

export type OffboardingCaseStatus = "draft" | "ready" | "scheduled" | "executed" | "cancelled";

export type FutureShiftsDisposition = "withdraw_future" | "keep_as_is";

/**
 * Guided end-of-employment case. Archive/hide is NOT termination —
 * execute ends employment, withdraws future assignments, and revokes team chat
 * eligibility while keeping historical payslips.
 */
export interface OffboardingCase {
  id: ID;
  orgId: ID;
  employeeId: ID;
  status: OffboardingCaseStatus;
  effectiveEndDate: ISODate;
  reason?: Employee["terminationReason"];
  futureShiftsDisposition: FutureShiftsDisposition;
  pendingRequestsNote?: string;
  outstandingTimeNote?: string;
  documentsNote?: string;
  finalPayReviewNote?: string;
  /** Manager confirmed the access step in the wizard (required before execute). */
  accessRevocationConfirmed?: boolean;
  /**
   * Deliberate exception: keep a separately authorised org membership after employment ends
   * (e.g. they remain a hiring manager). Default false — employment-linked access is revoked.
   */
  retainOrgMembership?: boolean;
  /** Set when membership was actually removed (or skipped via retainOrgMembership). */
  accessRevocationResult?: {
    membershipRevoked: boolean;
    membershipRetained: boolean;
    memberId?: ID;
  };
  /**
   * Durable execute-effect progress. Worker retries resume unfinished steps —
   * `employee.status === ended` alone is not success if revoke/withdraw/case steps remain.
   */
  executionProgress?: {
    endEmploymentDone?: boolean;
    withdrawFutureAssignmentsDone?: boolean;
    revokeOrgMembershipDone?: boolean;
    caseMarkedExecutedDone?: boolean;
  };
  checklist: Partial<Record<OffboardingStepKey, { done: boolean; note?: string }>>;
  startedBy: ID;
  executedAt?: ISODate;
  executedBy?: ID;
  /** When scheduled for a future effective date, durable job id for retryable execution. */
  scheduledJobId?: ID;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type ScheduledWorkforceJobStatus = "pending" | "running" | "succeeded" | "failed" | "cancelled";

/** Durable retryable workforce job (e.g. future-dated offboarding execution). */
export interface ScheduledWorkforceJob {
  id: ID;
  orgId: ID;
  kind: "offboarding_execute";
  payload: { caseId: ID; employeeId: ID };
  runAfter: ISODate;
  status: ScheduledWorkforceJobStatus;
  attempts: number;
  lastError?: string;
  /** When set, job is not claimable until this time (retry backoff). */
  nextAttemptAt?: ISODate;
  /**
   * Lease expiry for a `running` claim. Past this instant, another worker may
   * recover the job back to `pending` (crash / hung worker safety).
   */
  leaseExpiresAt?: ISODate;
  idempotencyKey: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/** Per-row outcome stored on an employee CSV import batch. */
export interface EmployeeImportRowResult {
  row: number;
  email?: string;
  action: "created" | "updated" | "skipped" | "error";
  employeeId?: ID;
  message?: string;
}

/**
 * Employee CSV import batch. Prefer all-or-nothing; when partial is allowed,
 * per-row results are stored here.
 */
export interface EmployeeImportBatch {
  id: ID;
  orgId: ID;
  fileName: string;
  status: "previewed" | "committed" | "failed" | "rolled_back";
  mode: "all_or_nothing" | "per_row";
  updateExisting: boolean;
  totalRows: number;
  createdRows: number;
  updatedRows: number;
  skippedRows: number;
  errorRows: number;
  results: EmployeeImportRowResult[];
  createdBy: ID;
  createdAt: ISODate;
  committedAt?: ISODate;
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
  kind?: "rest" | "meal";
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
  /** Why breaks are present, missing, or not planned. Empty breaks are not a taken meal. */
  breakPlanNote?: string;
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
  /** This person's planned breaks for their assigned interval. Not evidence they were taken. */
  plannedBreaks?: ShiftBreak[];
  breakPlanNote?: string;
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

/** One repeating weekday slot inside a schedule template (0=Mon … 6=Sun). */
export interface ScheduleTemplateSlot {
  weekday: number;
  startMinutes: number;
  endMinutes: number;
  /** When end is on the following local day (overnight). */
  endsNextDay?: boolean;
  workplaceId: ID;
  workplaceLabel: string;
  roleTitle: string;
  requiredHeadcount: number;
  requiredSkills: string[];
  preferredSkills: string[];
  requiredQualifications: string[];
  timezone: string;
  /** Break offsets from shift start, in minutes. */
  breaks: { startOffsetMinutes: number; endOffsetMinutes: number; paid: boolean }[];
}

/** Saved week pattern — apply creates draft shift_demands only. */
export interface ScheduleTemplate {
  id: ID;
  orgId: ID;
  name: string;
  description?: string;
  slots: ScheduleTemplateSlot[];
  sourceWeekMonday?: ISODate;
  createdBy: ID;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type ShiftSwapStatus = "requested" | "accepted" | "declined" | "approved" | "rejected" | "withdrawn" | "expired";

/**
 * Employee-initiated swap or cover request.
 * Chat never approves — deep-link to Schedule / My Job only.
 * Manager approve atomically withdraws/reassigns with version checks.
 */
export interface ShiftSwapRequest {
  id: ID;
  orgId: ID;
  assignmentId: ID;
  shiftId: ID;
  fromEmployeeId: ID;
  /** When set, only this employee can respond; open cover when omitted. */
  toEmployeeId?: ID;
  note?: string;
  status: ShiftSwapStatus;
  /** Assignment version at request time — approve refuses on mismatch. */
  fromAssignmentVersion: number;
  respondedAt?: ISODate;
  decidedBy?: ID;
  decidedAt?: ISODate;
  expiresAt?: ISODate;
  /** Assignment created for the cover employee on approve (when reassigned). */
  resultingAssignmentId?: ID;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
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
  /** Stable workplace IDs when known; preferred over label matching at employment handover. */
  workplaceIds?: ID[];
  employmentTypes: EmploymentType[];
  startDate: ISODate;
  /** Agreed ordinary hours per week (not availability or max hours). */
  hoursPerWeek: number;
  /**
   * Explicit pay arrangement for handover. Legacy offers may omit this —
   * handoff derives only when a single rate or salary field is present.
   */
  payArrangement?: "hourly" | "salaried" | "salary_and_overtime";
  /** Synthetic/demo hourly indication in cents when payArrangement is hourly. */
  payRateCents?: number;
  /** Weekly salary cents when payArrangement is salaried. */
  salaryCentsWeekly?: number;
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

/** Payroll profile. Full bank account numbers stay out of this demo store. The TFN and super membership are kept so pay can name the tax scale and the fund. */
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
  /** Employee or contractor. Changes which income types apply. */
  engagementType?: "employee" | "contractor";
  employmentBasis?: string;
  ordinaryEarningsRate?: string;
  /** Optional tracking group shared across employees. */
  employeeGroup?: string;
  /** State holiday list from payroll settings. */
  holidayGroup?: string;
  /** Public holidays in the pay period are listed on the payslip. */
  includeHolidaysInPayslips?: boolean;
  canApproveLeave?: boolean;
  canApproveTimesheets?: boolean;
  /** Employee who is pre-selected when this person submits a timesheet. */
  defaultTimesheetApproverId?: string;
  residencyStatus?: "australian" | "foreign" | "working_holiday";
  /** Digits only. Shown masked outside the tax form. */
  tfn?: string;
  tfnExemptionReason?: "applied" | "under_18" | "pension" | "not_quoted";
  claimsTaxFreeThreshold?: boolean;
  studyLoans?: ("help" | "vsl" | "fs" | "ssl" | "aasl")[];
  medicareLevy?: "standard" | "half" | "full";
  whmVisa?: "417" | "462";
  whmCountry?: string;
  /** Derived label from the declaration. Dollar withholding stays synthetic. */
  taxScaleType?: string;
  superFundLabel?: string;
  /** Membership number for the selected fund. Shown on the payslip with the wage super. */
  superMembershipNumber?: string;
  bankStatementText?: string;
  bankAccountName?: string;
  /**
   * Display/setup pay template lines (not a live award engine).
   * Hours are contractual weekly pattern labels — calculations stay synthetic until reviewed.
   */
  payTemplate?: {
    earnings: { rate: string; hoursPerWeek: number }[];
    deductions: { label: string }[];
    reimbursements: { label: string }[];
  };
  updatedAt: ISODate;
  version: number;
}

export interface PaySchedule {
  id: ID;
  orgId: ID;
  label: string;
  frequency: "weekly" | "fortnightly" | "monthly";
  /** Weekday name, kept for calendars that were saved before a first period was chosen. */
  payDay: string;
  /** First day of the first pay period. Later periods repeat from this date. */
  periodAnchor?: string;
  /** Payment date for the period that starts on periodAnchor. */
  paymentAnchor?: string;
}

/**
 * Rule-pack lifecycle for native payroll.
 * - synthetic: invented demo numbers; never live.
 * - pending_review: provisional instrument-style structures awaiting qualified sign-off.
 * - reviewed: signed off in docs/PAYROLL_COMPLIANCE_REGISTER.md (none yet).
 */
export type RulePackStatus = "synthetic" | "pending_review" | "reviewed";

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
  /** Casual loading in bps on ordinary base before weekday penalties (optional). */
  casualLoadingBps?: number;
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
export type TimesheetSource = "roster" | "manual" | "attendance";

export interface Timesheet {
  id: ID;
  orgId: ID;
  employeeId: ID;
  shiftId?: ID;
  /** Confirmed ShiftAssignment that produced this entry (roster → payroll). */
  assignmentId?: ID;
  /** roster = auto from confirmed assignment; manual = employee/manager form (exceptions / unrostered). attendance = clock punches. */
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
  /**
   * Prior approval retained when payable inputs change and status returns to submitted.
   * Historical evidence only — does not grant current approved status.
   */
  lastApprovalSnapshot?: {
    approvedBy: ID;
    revision: number;
    startsAt: ISODate;
    endsAt: ISODate;
    unpaidBreakMinutes?: number;
    earningsRate?: string;
    revokedAt: ISODate;
  };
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
  /** Attendance evidence that produced this entry (planned ≠ worked ≠ approved). */
  attendanceEventIds?: ID[];
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/** Punched attendance evidence. Corrections never mutate these rows. Idempotent per org via clientOpId. */
export type AttendanceEventKind = "clock_in" | "clock_out" | "break_start" | "break_end";

export interface AttendanceEvent {
  id: ID;
  orgId: ID;
  employeeId: ID;
  kind: AttendanceEventKind;
  /** Client-generated idempotency key (offline queue / retries). Unique per org. */
  clientOpId: string;
  /** Device wall-clock when the punch was taken. */
  deviceAt: ISODate;
  /** Set when the server accepts the op. Never invent for queued offline ops. */
  serverReceivedAt?: ISODate;
  workplaceId?: ID;
  assignmentId?: ID;
  /** @deprecated Prefer assignmentId. Kept for older demo rows. */
  shiftAssignmentId?: ID;
  breakPaid?: boolean;
  recordedBy?: ID;
  metadata?: Record<string, unknown>;
  createdAt: ISODate;
}

export type AttendanceSessionState = "not_started" | "clocked_in" | "on_break" | "clocked_out";

export type AttendanceCorrectionStatus = "pending" | "approved" | "rejected";

/** Proposed change to worked time; original AttendanceEvent rows stay untouched. */
export interface AttendanceCorrection {
  id: ID;
  orgId: ID;
  employeeId: ID;
  reason: string;
  proposedStartsAt?: ISODate;
  proposedEndsAt?: ISODate;
  relatedEventIds?: ID[];
  relatedTimesheetId?: ID;
  status: AttendanceCorrectionStatus;
  requestedBy: ID;
  reviewedBy?: ID;
  reviewReason?: string;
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
  /** Set when payroll is run per workspace. Company-wide runs omit this. */
  workplaceId?: ID;
  payScheduleId?: ID;
  /** Extra run for a calendar period. It does not move the next regular payday. */
  unscheduled?: boolean;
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

/** Sandbox / future live payment submission. Never invents bank settlement for live channel. */
export type PaymentSubmissionStatus = "queued" | "processing" | "settled" | "failed" | "timed_out";

export type PayrollChannel = "sandbox" | "live";

export interface PaymentSubmission {
  id: ID;
  orgId: ID;
  payRunId: ID;
  idempotencyKey: string;
  channel: PayrollChannel;
  status: PaymentSubmissionStatus;
  amountCents: number;
  providerRef?: string;
  failureReason?: string;
  createdAt: ISODate;
  updatedAt: ISODate;
  settledAt?: ISODate;
}

/** STP Phase 2 sandbox lodging state. Production ATO acceptance is never invented. */
export type StpSubmissionStatus = "queued" | "accepted" | "rejected" | "correction_accepted";

export interface StpSubmission {
  id: ID;
  orgId: ID;
  payRunId: ID;
  idempotencyKey: string;
  channel: PayrollChannel;
  status: StpSubmissionStatus;
  rejectionCode?: string;
  rejectionReason?: string;
  /** Prior rejected submission this correction supersedes. */
  correctsSubmissionId?: string;
  providerRef?: string;
  label: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/** Sandbox super guarantee payment / reporting submission (separate from wage payment). */
export type SuperSandboxSubmissionStatus = "queued" | "submitted" | "accepted" | "rejected";

export interface SuperSandboxSubmission {
  id: ID;
  orgId: ID;
  payRunId: ID;
  idempotencyKey: string;
  channel: PayrollChannel;
  status: SuperSandboxSubmissionStatus;
  amountCents: number;
  rejectionReason?: string;
  providerRef?: string;
  label: string;
  createdAt: ISODate;
  updatedAt: ISODate;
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
 * Group rooms are private to the teammates who were added.
 */
export interface TeamConversation {
  id: ID;
  orgId: ID;
  kind: "direct" | "workplace" | "group";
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
