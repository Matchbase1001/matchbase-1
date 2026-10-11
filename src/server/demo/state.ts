import type {
  Application,
  AuditLog,
  Candidate,
  CandidateInvitation,
  ClarificationRequest,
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
  SavedFilter,
  Shortlist,
  StaffingPlan,
  Subscription,
  SubscriptionPlan,
  SupportIssue,
  TalentPool,
  UsageEvent,
  User,
  WorkforceScenario,
} from "@/lib/domain/types";

export const DEMO_STATE_VERSION = 4;

export interface Credential {
  userId: string;
  passwordHash: string;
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
  organisations: Organisation[];
  members: OrgMember[];
  orgInvitations: OrgInvitation[];
  jobs: Job[];
  candidates: Candidate[];
  applications: Application[];
  clarifications: ClarificationRequest[];
  shortlists: Shortlist[];
  savedFilters: SavedFilter[];
  interviews: Interview[];
  talentPools: TalentPool[];
  candidateInvitations: CandidateInvitation[];
  staffingPlans: StaffingPlan[];
  workforceScenarios: WorkforceScenario[];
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
}
