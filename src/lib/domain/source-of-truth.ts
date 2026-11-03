/**
 * Authoritative shared records (R7) — documentation-as-code navigation only.
 * No runtime behaviour. Full rules: docs/SOURCE_OF_TRUTH.md.
 *
 * Storage modes (demo JSON vs Supabase tables) share these domain shapes;
 * do not invent parallel product stores.
 */

/** Stable entity keys used in docs and reviews. */
export const SOT_ENTITIES = [
  "person_account",
  "organisation_membership",
  "candidate_application",
  "offer_accepted_revision",
  "employment_episode",
  "role_workplace_terms_pay",
  "availability_leave",
  "shift_demand_assignment",
  "attendance_evidence",
  "canonical_timesheet",
  "correction_approval",
  "payroll_calc_run_payslip",
  "payment_stp_super",
  "conversation_notification_request",
] as const;

export type SotEntity = (typeof SOT_ENTITIES)[number];

export type SotRecord = {
  entity: SotEntity;
  /** Primary Postgres table(s) / demo collection name. */
  tableOrCollection: string;
  /** Domain type module. */
  domainModule: string;
  /** Pure logic helpers when relevant. */
  logicModules?: readonly string[];
  /** Representative App Router screens that filter this record (not copies). */
  screenPaths: readonly string[];
  /** Short mutation authority hint (permissions / actor). */
  mutators: string;
};

/**
 * Canonical map for navigation. Keep in sync with docs/SOURCE_OF_TRUTH.md.
 */
export const SOURCE_OF_TRUTH: readonly SotRecord[] = [
  {
    entity: "person_account",
    tableOrCollection: "profiles (demo: users)",
    domainModule: "src/lib/domain/types.ts#User",
    logicModules: ["src/server/auth/"],
    screenPaths: ["/(auth)/login", "/candidate/settings", "/employer/account"],
    mutators: "self profile; platform admin for platform_role; signup creates row",
  },
  {
    entity: "organisation_membership",
    tableOrCollection: "organisations, org_members, org_invitations, org_workplaces",
    domainModule: "src/lib/domain/types.ts#Organisation|OrgMember|Workplace",
    logicModules: ["src/lib/access/permissions.ts"],
    screenPaths: ["/employer/team", "/employer/settings", "/employer/verification", "/(public)/join/[token]"],
    mutators: "team:manage, settings:manage, locations:assign; invitee accepts",
  },
  {
    entity: "candidate_application",
    tableOrCollection: "candidates, applications",
    domainModule: "src/lib/domain/types.ts#Candidate|Application",
    logicModules: ["src/lib/matching/"],
    screenPaths: ["/employer/jobs/[id]", "/employer/candidates/[id]", "/candidate/profile", "/(public)/apply/[slug]"],
    mutators: "candidate owns profile; employer applications:* (+ move_sensitive for offer/hired)",
  },
  {
    entity: "offer_accepted_revision",
    tableOrCollection: "offers",
    domainModule: "src/lib/domain/workforce.ts#Offer",
    screenPaths: ["/employer/hiring", "/candidate/employee"],
    mutators: "offers:issue; candidate accepts/declines current revision only",
  },
  {
    entity: "employment_episode",
    tableOrCollection: "employees",
    domainModule: "src/lib/domain/workforce.ts#Employee",
    logicModules: ["src/lib/workforce/employment-lifecycle.ts", "src/lib/workforce/offboarding.ts"],
    screenPaths: ["/employer/employees", "/employer/payroll/employees/[id]", "/candidate/employee"],
    mutators: "employees:edit|offboard; invitation/offer acceptance creates episode",
  },
  {
    entity: "role_workplace_terms_pay",
    tableOrCollection: "employees (+ payroll_profiles, contracts)",
    domainModule: "src/lib/domain/workforce.ts#Employee|PayrollProfile|Contract",
    logicModules: ["src/lib/workforce/readiness.ts"],
    screenPaths: ["/employer/payroll/employees/[id]", "/candidate/employee"],
    mutators: "employees:edit, payroll:manage_data, onboarding:review; signed contract content immutable",
  },
  {
    entity: "availability_leave",
    tableOrCollection: "candidates.availability; employees.availability; employees.leave",
    domainModule: "src/lib/domain/types.ts#WeeklyAvailability; workforce.ts#LeaveRecord",
    screenPaths: ["/candidate/availability", "/employer/payroll/leave", "/employer/roster"],
    mutators: "candidate availability; leave request + requests:approve / decideLeave",
  },
  {
    entity: "shift_demand_assignment",
    tableOrCollection: "shift_demands, shift_assignments",
    domainModule: "src/lib/domain/workforce.ts#ShiftDemand|ShiftAssignment",
    logicModules: ["src/lib/workforce/planner.ts", "src/lib/workforce/roster-builder.ts"],
    screenPaths: ["/employer/roster", "/candidate/employee"],
    mutators: "roster:edit|publish; worker accept/decline; manager confirm/withdraw",
  },
  {
    entity: "attendance_evidence",
    tableOrCollection: "attendance_events",
    domainModule: "src/lib/domain/workforce.ts#AttendanceEvent",
    logicModules: ["src/lib/workforce/attendance.ts"],
    screenPaths: ["/candidate/employee"],
    mutators: "employee/kiosk punch (idempotent clientOpId); never mutate accepted punches",
  },
  {
    entity: "canonical_timesheet",
    tableOrCollection: "timesheets",
    domainModule: "src/lib/domain/workforce.ts#Timesheet",
    logicModules: ["src/lib/workforce/payable-time.ts", "src/lib/workforce/timesheet-review.ts"],
    screenPaths: ["/employer/payroll/timesheets", "/employer/payroll/timesheets/[employeeId]", "/candidate/employee"],
    mutators: "timesheets:create|approve; one open payable row per assignment",
  },
  {
    entity: "correction_approval",
    tableOrCollection: "attendance_corrections; timesheets status/snapshots; pay_runs status",
    domainModule: "src/lib/domain/workforce.ts#AttendanceCorrection|Timesheet|PayRun",
    screenPaths: ["/employer/payroll/timesheets", "/employer/payroll/pay-runs"],
    mutators: "worker requests correction; manager reviews; timesheet/pay-run approvers",
  },
  {
    entity: "payroll_calc_run_payslip",
    tableOrCollection: "pay_runs, payslips, rule_packs, payroll_profiles",
    domainModule: "src/lib/domain/workforce.ts#PayRun|Payslip|RulePack",
    logicModules: ["src/lib/payroll/calc.ts", "src/lib/workforce/readiness.ts"],
    screenPaths: ["/employer/payroll", "/employer/payroll/pay-runs", "/employer/payroll/history"],
    mutators: "payroll:calculate|approve|manage_data; never rewrite finalised runs",
  },
  {
    entity: "payment_stp_super",
    tableOrCollection: "aba_exports, payment_submissions, stp_submissions, super_sandbox_submissions",
    domainModule: "src/lib/domain/workforce.ts#PaymentSubmission|StpSubmission|SuperSandboxSubmission|AbaExport",
    screenPaths: ["/employer/payroll/stp", "/employer/payroll/super"],
    mutators: "payroll:export_aba|report; sandbox until live credentials (PAYROLL_DEPENDENCIES)",
  },
  {
    entity: "conversation_notification_request",
    tableOrCollection: "conversations; team_conversations; notifications; leave/swap/extra-hours/recruitment requests",
    domainModule: "src/lib/domain/types.ts#Conversation|Notification; workforce.ts#TeamConversation",
    logicModules: ["src/server/services/team-chat.ts"],
    screenPaths: ["/employer/messages", "/employer/messages/team", "/candidate/messages", "/employer/notifications", "/employer/requests"],
    mutators: "room parties; notification owner mark-read; request submit/approve per type",
  },
] as const;

/** Propagation triggers that must never silently rewrite history. */
export const SOT_PROPAGATION_RULES = [
  "accepted_terms_to_employment_draft",
  "onboarding_readiness_to_schedule_payroll_eligibility",
  "approved_leave_to_availability_shifts",
  "published_schedule_to_workers",
  "actual_vs_planned_converge_timesheet",
  "payable_change_to_review_recalc",
  "resolved_requests_leave_queues",
  "ended_employment_access_vs_history",
] as const;

export type SotPropagationRule = (typeof SOT_PROPAGATION_RULES)[number];
