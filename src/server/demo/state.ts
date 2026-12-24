import type {
  Application,
  AuditLog,
  Candidate,
  CandidateInvitation,
  ClarificationRequest,
  Conversation,
  DataAccessLog,
  HiringScenario,
  ImportJob,
  Interview,
  Invoice,
  Job,
  MatchingRun,
  Notification,
  OrgInvitation,
  OrgMember,
  Organisation,
  OrganisationClaim,
  OrganisationAccessRequest,
  PermissionSet,
  SavedFilter,
  Shortlist,
  Subscription,
  SubscriptionPlan,
  SupportIssue,
  TalentPool,
  UsageEvent,
  User,
} from "@/lib/domain/types";
import type { AbaExport, AttendanceCorrection, AttendanceEvent, Contract, Employee, EmployeeImportBatch, Offer, OffboardingCase, OnboardingTask, OutboxEvent, PayRun, PayrollHandoff, PayrollProfile, PaySchedule, Payslip, RecruitmentRequest, ShiftAssignment, ShiftDemand, Timesheet } from "@/lib/domain/workforce";

export const DEMO_STATE_VERSION = 11;

export interface Credential {
  userId: string;
  passwordHash: string;
}

/** A Google or Apple account linked to a user, keyed by the provider's stable subject id. */
export interface AuthIdentity {
  id: string;
  userId: string;
  provider: "google" | "apple";
  subject: string;
  email?: string;
  createdAt: string;
  lastUsedAt: string;
}

export interface DeletionRequest {
  id: string;
  userId: string;
  candidateId?: string;
  requestedAt: string;
  status: "pending" | "completed";
}

/**
 * The complete demo dataset. In Supabase mode each collection corresponds to
 * a table (see supabase/migrations); in demo mode it lives in memory and is
 * persisted to a local JSON file so the demo survives restarts.
 */
export interface DemoState {
  version: number;
  seededAt: string;
  users: User[];
  credentials: Credential[];
  /** Absent on data saved before Google and Apple sign-in existed. */
  authIdentities?: AuthIdentity[];
  organisations: Organisation[];
  /** Pending/resolved organisation representation claims (non-exclusive). */
  organisationClaims?: OrganisationClaim[];
  /** Requests to join an organisation that already verified an ABN. */
  organisationAccessRequests?: OrganisationAccessRequest[];
  members: OrgMember[];
  permissionSets: PermissionSet[];
  /** Owner-facing access reconciliation queue (built-in set migrations). */
  accessReviewItems?: import("@/lib/access/reconcile-built-in-sets").AccessReviewItem[];
  orgInvitations: OrgInvitation[];
  jobs: Job[];
  candidates: Candidate[];
  applications: Application[];
  clarifications: ClarificationRequest[];
  /** Absent on data saved before chat rooms existed. */
  conversations?: Conversation[];
  shortlists: Shortlist[];
  savedFilters: SavedFilter[];
  interviews: Interview[];
  talentPools: TalentPool[];
  candidateInvitations: CandidateInvitation[];
  hiringScenarios: HiringScenario[];
  plans: SubscriptionPlan[];
  subscriptions: Subscription[];
  usage: UsageEvent[];
  invoices: Invoice[];
  notifications: Notification[];
  auditLogs: AuditLog[];
  dataAccessLogs: DataAccessLog[];
  importJobs: ImportJob[];
  matchingRuns: MatchingRun[];
  supportIssues: SupportIssue[];
  deletionRequests: DeletionRequest[];
  /** Workforce/payroll collections. Absent on data saved before this feature; backfilled on load. */
  employees?: Employee[];
  shiftDemands?: ShiftDemand[];
  shiftAssignments?: ShiftAssignment[];
  scheduleTemplates?: import("@/lib/domain/workforce").ScheduleTemplate[];
  shiftSwapRequests?: import("@/lib/domain/workforce").ShiftSwapRequest[];
  /** Expo push tokens for the phone app, by user. */
  pushTokens?: { token: string; userId: string; platform: string; updatedAt: string }[];
  /** Interview days employers open for self-booking. */
  interviewDays?: import("@/lib/interviews/booking").InterviewDay[];
  extraHoursRequests?: import("@/lib/domain/workforce").ExtraHoursRequest[];
  recruitmentRequests?: RecruitmentRequest[];
  offers?: Offer[];
  contracts?: Contract[];
  onboardingTasks?: OnboardingTask[];
  payrollProfiles?: PayrollProfile[];
  paySchedules?: PaySchedule[];
  payrollHandoffs?: PayrollHandoff[];
  timesheets?: Timesheet[];
  /** Clock / break punches for attendance → timesheet flows. */
  attendanceEvents?: AttendanceEvent[];
  /** Proposed worked-time changes; never mutate AttendanceEvent evidence. */
  attendanceCorrections?: AttendanceCorrection[];
  payRuns?: PayRun[];
  payslips?: Payslip[];
  abaExports?: AbaExport[];
  /** Sandbox payment submissions (never real money). */
  paymentSubmissions?: import("@/lib/domain/workforce").PaymentSubmission[];
  /** STP sandbox lodging records (never real ATO acceptance for live). */
  stpSubmissions?: import("@/lib/domain/workforce").StpSubmission[];
  /** Super sandbox submissions (separate from wage payment). */
  superSandboxSubmissions?: import("@/lib/domain/workforce").SuperSandboxSubmission[];
  outboxEvents?: OutboxEvent[];
  /** Durable notification fan-out queue (demo parity with notification_outbox). */
  notificationOutbox?: import("@/lib/notifications/types").NotificationOutboxEvent[];
  /** Workplace team messaging (employment-authorised; separate from hiring conversations). */
  teamConversations?: import("@/lib/domain/workforce").TeamConversation[];
  /** Candidate-owned personal entitlements (e.g. Matchbase Plus). Never client-supplied. */
  userEntitlements?: import("@/lib/domain/workforce").UserEntitlement[];
  autoApplyPolicies?: import("@/lib/domain/workforce").AutoApplyPolicy[];
  autoApplyQueue?: import("@/lib/domain/workforce").AutoApplyQueueItem[];
  /** Employer invitations to join a company (acceptance creates the employment). */
  employmentInvitations?: import("@/lib/domain/workforce").EmploymentInvitation[];
  /** Shareable Teams workspace invite links. */
  workspaceInvites?: import("@/lib/domain/workforce").WorkspaceInvite[];
  /** Per-employment availability requests. One pending request per employment. */
  availabilityRequests?: import("@/lib/domain/workforce").AvailabilityRequest[];
  /** Employee CSV import batches with per-row results. */
  employeeImportBatches?: EmployeeImportBatch[];
  /** Guided offboarding cases (distinct from archive/hide). */
  offboardingCases?: OffboardingCase[];
  /** Durable retryable jobs (e.g. future-dated offboarding execution). */
  scheduledWorkforceJobs?: import("@/lib/domain/workforce").ScheduledWorkforceJob[];
  /** Bumps when My Team demo staff layout needs a one-time reset (moves still persist after). */
  teamDemoRevision?: number;
  /** Job-seeker Matchbase Premium. Separate from organisation subscriptions. */
  candidateSubscriptions?: import("@/lib/premium/types").CandidateSubscription[];
  candidateInvoices?: import("@/lib/premium/types").CandidateInvoice[];
  stripeEvents?: import("@/lib/premium/types").StripeEventRecord[];
  premiumResumes?: import("@/lib/premium/types").ResumeDocument[];
  premiumCoverLetters?: import("@/lib/premium/types").CoverLetter[];
  premiumInterviews?: import("@/lib/premium/types").InterviewSession[];
  premiumCareerGoals?: import("@/lib/premium/types").CareerGoal[];
  premiumSavedSearches?: import("@/lib/premium/types").SavedSearch[];
  premiumAlertProfiles?: import("@/lib/premium/types").JobAlertProfile[];
  premiumJobSignals?: import("@/lib/premium/types").JobSignal[];
  premiumAiUsage?: import("@/lib/premium/types").AiUsage[];
  premiumMatchNotes?: import("@/lib/premium/types").MatchNote[];
  /** Platform switches. Absent means live mode. Does not store candidate or application data. */
  platform?: { betaMode?: boolean };
}
