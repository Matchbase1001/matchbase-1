/**
 * Mobile API contract (`/api/v1`). Pure types shared by the Next.js route
 * handlers and the Expo app — no runtime code and no server imports.
 *
 * Imports stay relative (no `@/` alias) so the mobile project can type-check
 * this file through its own tsconfig paths.
 */
import type {
  AnswerValue,
  ApplicationQuestion,
  ClarificationAnswerType,
  ConsentType,
  CriterionStatus,
  EssentialOutcome,
  EvidenceSource,
  InterviewFormat,
  InterviewStatus,
  Notification,
  OrgRole,
  PipelineStage,
  RequirementKind,
  SearchStatus,
  WeeklyAvailability,
} from "../domain/types";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type ApiErrorCode = "bad_request" | "validation_failed" | "unauthenticated" | "forbidden" | "demo_disabled" | "not_found" | "conflict" | "rate_limited" | "internal";

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; fields?: Record<string, string> };
}

export type Tone = "neutral" | "primary" | "warning" | "positive" | "danger" | "intelligence";

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

// ---------------------------------------------------------------------------
// Auth & session
// ---------------------------------------------------------------------------

export type AppMode = "candidate" | "employer";

export interface LoginRequest {
  email: string;
  password: string;
}

export type DemoPersonaId = "owner" | "recruiter" | "hiring_manager" | "candidate";

export interface DemoPersona {
  id: DemoPersonaId;
  name: string;
  role: string;
  description: string;
  mode: AppMode;
}

export interface DemoPersonasResponse {
  personas: DemoPersona[];
  notice: string;
}

export interface DemoLoginRequest {
  persona: DemoPersonaId;
}

/** Coarse capabilities derived from the server-side role → permission map. UI hints only; the server re-checks every action. */
export interface EmployerCapabilities {
  viewApplications: boolean;
  moveStage: boolean;
  moveSensitiveStage: boolean;
  shortlist: boolean;
  sendClarifications: boolean;
  writeNotes: boolean;
  manageInterviews: boolean;
}

export interface MembershipSummary {
  orgId: string;
  orgName: string;
  role: OrgRole;
  roleLabel: string;
  isDemo: boolean;
}

export interface MeResponse {
  user: { id: string; name: string; email: string; isDemo: boolean };
  modes: AppMode[];
  candidateId: string | null;
  activeOrg: (MembershipSummary & { title: string; planName: string; can: EmployerCapabilities }) | null;
  memberships: MembershipSummary[];
  /** Platform administrators use the web admin area; the app has no admin mode. */
  platformAdmin: boolean;
  /** "live" when the server runs on the real database. */
  dataMode: "demo" | "live";
}

export interface SessionResponse {
  /** Send as `Authorization: Bearer`. Live mode: a Supabase access token (about an hour). Demo: a 7-day signed token. */
  token: string;
  /** Live mode only: exchange at POST /auth/refresh before `expiresAt`. */
  refreshToken?: string;
  expiresAt: string;
  me: MeResponse;
}

export interface SwitchOrgRequest {
  orgId: string;
}

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

export type NotificationLink = { screen: "employer.application"; id: string } | { screen: "employer.interviews" } | { screen: "candidate.inbox" } | { screen: "candidate.applications" };

export interface NotificationItem {
  id: string;
  kind: Notification["kind"];
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  link: NotificationLink | null;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unread: number;
  /** Always states that delivery is in-app only. */
  channelNote: string;
}

// ---------------------------------------------------------------------------
// Candidate
// ---------------------------------------------------------------------------

/** What candidates see about an application. Internal stages (e.g. shortlisted) are deliberately coarsened. */
export interface CandidateStatus {
  label: string;
  tone: Tone;
  hint: string;
}

export interface FitHeadline {
  label: string;
  tone: Tone;
}

export interface EmployerSideCriterion {
  requirementId: string;
  label: string;
  essential: boolean;
  status: CriterionStatus;
  statusLabel: string;
  /** Candidate-facing explanation, e.g. "You'll be asked: …". */
  detail: string;
}

export type PreferenceStatus = "aligned" | "partial" | "misaligned" | "unknown";

export interface CandidateSideDimension {
  key: string;
  label: string;
  status: PreferenceStatus;
  explanation: string;
}

/** Two separate, explainable dimensions — never one opaque score. */
export interface TwoWayFit {
  employerSide: { essential: EssentialOutcome; headline: FitHeadline; criteria: EmployerSideCriterion[] };
  candidateSide: { alignedCount: number; total: number; summary: string; dimensions: CandidateSideDimension[] };
}

export interface JobListItem {
  id: string;
  title: string;
  orgName: string;
  location: string;
  city: string;
  arrangementLabel: string;
  employmentTypeLabel: string;
  salaryLabel: string;
  applied: boolean;
  fit: { essential: EssentialOutcome; headline: FitHeadline; alignedCount: number; total: number; summary: string };
}

export interface JobListResponse extends Paginated<JobListItem> {
  cities: string[];
}

export interface InterviewSummary {
  id: string;
  scheduledAt: string;
  timezone: string;
  durationMinutes: number;
  format: InterviewFormat;
  formatLabel: string;
  location: string;
  status: InterviewStatus;
  statusLabel: string;
}

export interface CandidateApplication {
  id: string;
  jobId: string;
  jobTitle: string;
  orgName: string;
  location: string;
  status: CandidateStatus;
  appliedAt: string;
  updatedAt: string;
  pendingQuestions: number;
  nextInterview: InterviewSummary | null;
  canWithdraw: boolean;
}

export interface CandidateJobDetail {
  job: {
    id: string;
    title: string;
    shareUrl?: string;
    orgName: string;
    department: string;
    description: string;
    responsibilities: string[];
    location: string;
    arrangementLabel: string;
    employmentTypeLabel: string;
    salaryLabel: string;
    weeklyHoursLabel: string;
    startDate: string | null;
    deadline: string | null;
  };
  fit: TwoWayFit;
  application: { id: string; appliedAt: string; status: CandidateStatus } | null;
  invitation: { id: string; status: string; message: string } | null;
  canApply: boolean;
  closedReason: string | null;
  /** Includes `showIf` conditional logic; the server re-validates visibility on submit. */
  questions: ApplicationQuestion[];
  /** Answers already stated in the saved profile. */
  prefill: Record<string, AnswerValue>;
  /** The résumé saved on the profile. It's attached when a job asks for one. */
  savedResume?: { fileName: string; uploadedAt: string } | null;
}

export interface ApplyRequest {
  answers: Record<string, AnswerValue>;
}

export interface ApplyResponse {
  applicationId: string;
  questionsAsked: number;
  /** Set when Autopilot shortlisted them: their private interview-booking page. */
  bookingPath?: string;
}

export interface CandidateDashboard {
  firstName: string;
  isDemo: boolean;
  counts: { activeApplications: number; upcomingInterviews: number; pendingQuestions: number; newInvitations: number };
  firstPendingQuestion: { orgName: string; question: string } | null;
  marketplace: MarketplaceMode;
  recentApplications: CandidateApplication[];
  recommendedJobs: JobListItem[];
  freshness: {
    availability: { summary: string; status: "fresh" | "ageing" | "stale"; label: string };
    pay: { summary: string; status: "fresh" | "ageing" | "stale"; label: string };
  };
}

export type ClarificationStatus = "pending" | "answered" | "expired" | "cancelled" | "declined";

export interface ClarificationItem {
  id: string;
  orgName: string;
  jobTitle: string;
  question: string;
  reason: string;
  answerType: ClarificationAnswerType;
  options: string[] | null;
  status: ClarificationStatus;
  statusLabel: string;
  createdAt: string;
  dueAt: string;
  overdue: boolean;
  answer: string | null;
}

export interface ClarificationsResponse {
  pending: ClarificationItem[];
  history: ClarificationItem[];
  weeklyLimit: number;
}

export interface AnswerClarificationRequest {
  value: string | number | boolean;
}

export interface CandidateInvitationItem {
  id: string;
  orgName: string;
  jobId: string;
  jobTitle: string;
  message: string;
  status: "pending" | "accepted" | "declined" | "info_requested" | "expired";
  sentAt: string;
  respondedAt: string | null;
  candidateMessage: string | null;
}

/** Accepting an invitation means applying with your profile (POST /candidate/jobs/:id/apply). */
export interface InvitationRespondRequest {
  response: "declined" | "info_requested";
  message?: string;
}

export interface CandidateInterviewItem extends InterviewSummary {
  applicationId: string;
  jobTitle: string;
  orgName: string;
  canRespond: boolean;
}

export interface InterviewRespondRequest {
  response: "confirmed" | "reschedule_requested";
  message?: string;
}

export interface CandidateInbox {
  clarifications: ClarificationsResponse;
  invitations: CandidateInvitationItem[];
  interviews: CandidateInterviewItem[];
  /** States that calendar sync is not connected. */
  calendarNote: string;
}

export interface AvailabilityResponse {
  availability: WeeklyAvailability;
  updatedAt: string;
  summary: string;
  totalHours: number;
  activeApplications: { id: string; label: string }[];
}

export interface UpdateAvailabilityRequest {
  availability: Pick<WeeklyAvailability, "timezone" | "days" | "maxWeeklyHours" | "minWeeklyHours">;
  shareWithApplicationIds: string[];
}

export interface UpdateAvailabilityResponse {
  updatedApplications: number;
}

export interface CandidateProfile {
  /** The résumé saved on the profile, attached to applications that ask for one. */
  resume?: { fileName: string; uploadedAt: string } | null;
  fullName: string;
  preferredName: string;
  email: string;
  phone: string | null;
  headline: string;
  summary: string;
  locationLabel: string;
  searchStatus: SearchStatus;
  searchStatusLabel: string;
  skills: string[];
  languages?: { name: string; level: "basic" | "conversational" | "fluent" | "native" }[];
  yearsExperience: number;
  workRights: boolean | null;
  qualifications: { name: string; expiresAt: string | null; sourceLabel: string }[];
  experience: { title: string; employer: string; startDate: string; endDate: string | null }[];
  profileUpdatedAt: string;
  isDemo: boolean;
}

export interface UpdateProfileRequest {
  fullName?: string;
  preferredName?: string;
  phone?: string;
  headline?: string;
  summary?: string;
  searchStatus?: SearchStatus;
  skills?: string[];
  languages?: { name: string; level: "basic" | "conversational" | "fluent" | "native" }[];
  workRights?: boolean | null;
}

export type MarketplaceMode = "visible" | "paused" | "hidden";

export interface ConsentHistoryItem {
  id: string;
  type: ConsentType;
  typeLabel: string;
  granted: boolean;
  at: string;
  context: string;
}

export interface PrivacyResponse {
  marketplace: { mode: MarketplaceMode; explanation: string };
  consents: { clarificationMessages: boolean; marketingEmail: boolean };
  history: ConsentHistoryItem[];
  accessLog: { id: string; orgName: string; purposeLabel: string; at: string }[];
  pendingDeletion: boolean;
}

export interface SetMarketplaceRequest {
  mode: MarketplaceMode;
}

export interface SetConsentRequest {
  type: "clarification_messages" | "marketing_email";
  granted: boolean;
}

// ---------------------------------------------------------------------------
// Employer
// ---------------------------------------------------------------------------

export interface EmployerJobSummary {
  id: string;
  title: string;
  /** Public application link to share (applicants sign up, then apply). */
  shareUrl?: string;
  status: "draft" | "open" | "paused" | "closed";
  location: string;
  employmentTypeLabel: string;
  applications: number;
  newLast7d: number;
  meets: number;
  missingInfo: number;
  needsReview: number;
  doesNotMeet: number;
  shortlisted: number;
  pendingClarifications: number;
  createdAt: string;
}

export interface EmployerInterviewItem extends InterviewSummary {
  applicationId: string;
  candidateName: string;
  jobTitle: string;
  calendarSync: "not_connected" | "synced" | "failed";
}

export interface EmployerDashboard {
  orgName: string;
  isDemo: boolean;
  periodDays: number;
  totals: {
    activeJobs: number;
    applications: number;
    meets: number;
    insufficient: number;
    needsReview: number;
    doesNotMeet: number;
    readyForReview: number;
    shortlisted: number;
    pendingClarifications: number;
    clarificationResponseRate: number | null;
    upcomingInterviews: number;
    avgHoursToReview: number | null;
  };
  funnel: { stage: PipelineStage; label: string; count: number }[];
  pendingClarifications: { id: string; applicationId: string; candidateName: string; question: string; jobTitle: string; dueAt: string }[];
  upcomingInterviews: EmployerInterviewItem[];
  openJobs: EmployerJobSummary[];
}

export interface EmployerJobDetail {
  job: EmployerJobSummary & {
    department: string;
    description: string;
    salaryLabel: string;
    weeklyHoursLabel: string;
    arrangementLabel: string;
    requirementsVersion: number;
    requirements: { id: string; label: string; kind: RequirementKind; weight: number; typeLabel: string; rationale: string | null }[];
  };
}

export type ApplicationSort = "score" | "recent" | "name" | "missing" | "roster";

export interface ApplicationListItem {
  id: string;
  candidateName: string;
  location: string;
  headline: string;
  stage: PipelineStage;
  stageLabel: string;
  essential: EssentialOutcome;
  essentialLabel: string;
  score: number | null;
  coverage: number;
  missingCount: number;
  firstMissing: string | null;
  summary: string;
  appliedAt: string;
  pendingClarifications: number;
  markedForReview: boolean;
  overridden: boolean;
}

export interface ApplicationListResponse extends Paginated<ApplicationListItem> {
  facets: { essential: Record<EssentialOutcome, number>; missing: number };
}

export interface CriterionDetail {
  requirementId: string;
  label: string;
  kind: RequirementKind;
  weight: number;
  status: CriterionStatus;
  statusLabel: string;
  score: number;
  explanation: string;
  evidence: { source: EvidenceSource; sourceLabel: string; detail: string } | null;
  compromise: string | null;
}

export interface StageOption {
  id: PipelineStage;
  label: string;
  sensitive: boolean;
  allowed: boolean;
}

export interface EmployerApplicationDetail {
  id: string;
  jobId: string;
  jobTitle: string;
  stage: PipelineStage;
  stageLabel: string;
  sourceLabel: string;
  appliedAt: string;
  markedForReview: boolean;
  /** Contact details are shared with the organisation because the candidate applied (same as the web review page). */
  candidate: { id: string; name: string; headline: string; location: string; email: string; phone: string | null; isDemo: boolean };
  match: {
    essential: EssentialOutcome;
    essentialLabel: string;
    preferenceScore: number | null;
    preferenceCoverage: number;
    summary: string;
    /** Why they rank here (two lines) and three interview questions, from the job's requirements only. */
    brief?: { why: [string, string]; questions: string[] };
    compromises: string[];
    criteria: CriterionDetail[];
    requirementsVersion: number;
  };
  /** Suggested clarification questions for unknown information. */
  missing: { key: string; question: string; reason: string; alreadyAsked: boolean }[];
  clarificationAllowance: number;
  clarifications: {
    id: string;
    question: string;
    status: ClarificationStatus;
    askedBy: string;
    createdAt: string;
    dueAt: string;
    answer: string | null;
    answeredAt: string | null;
    outcomeChange: { before: EssentialOutcome; after: EssentialOutcome; beforeLabel: string; afterLabel: string } | null;
  }[];
  notes: { id: string; body: string; author: string; at: string }[];
  history: { stage: PipelineStage; label: string; by: string; at: string; note: string | null }[];
  interviews: EmployerInterviewItem[];
  override: { decision: string; reason: string; by: string; at: string } | null;
  stages: StageOption[];
  interviewers: { id: string; name: string }[];
  shortlists: { id: string; name: string }[];
  timezone: string;
  can: EmployerCapabilities;
}

export interface RequestClarificationRequest {
  keys: string[];
}

export interface RequestClarificationResponse {
  sent: number;
}

export interface MoveStageRequest {
  stage: PipelineStage;
  note?: string;
}

export interface AddToShortlistRequest {
  shortlistId?: string;
  newName?: string;
}

export interface AddNoteRequest {
  body: string;
}

export interface ScheduleInterviewRequest {
  /** Wall-clock time in the organisation's time zone, "YYYY-MM-DDTHH:mm". */
  local: string;
  durationMinutes: number;
  format: InterviewFormat;
  locationOrLink: string;
  interviewerIds: string[];
}

export interface EmployerInterviewsResponse {
  attention: EmployerInterviewItem[];
  upcoming: EmployerInterviewItem[];
  past: EmployerInterviewItem[];
  calendarNote: string;
}

export interface OkResponse {
  ok: true;
  message?: string;
}
