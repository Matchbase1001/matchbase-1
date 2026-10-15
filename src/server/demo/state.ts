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

export const DEMO_STATE_VERSION = 5;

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
  permissionSets: PermissionSet[];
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
}
