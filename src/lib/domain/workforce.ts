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
  fullName: string;
  email: string;
  workplaceIds: ID[];
  roleTitle: string;
  skills: string[];
  qualifications: QualificationFact[];
  employmentTypes: EmploymentType[];
  startDate: ISODate;
  endDate?: ISODate;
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

export interface LeaveRecord {
  id: ID;
  employeeId: ID;
  kind: "leave" | "unavailable";
  /** Instants (ISO timestamps). */
  startsAt: ISODate;
  endsAt: ISODate;
  status: "pending" | "approved" | "declined";
  note?: string;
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

export interface Timesheet {
  id: ID;
  orgId: ID;
  employeeId: ID;
  shiftId?: ID;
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
