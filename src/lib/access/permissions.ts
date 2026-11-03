import type { OrgRole, PermissionLevel } from "@/lib/domain/types";

export type Permission =
  | "jobs:create"
  | "jobs:edit"
  | "jobs:publish"
  | "applications:view"
  | "applications:move"
  | "applications:move_sensitive"
  | "applications:override"
  | "notes:write"
  | "clarifications:send"
  | "interviews:manage"
  | "feedback:write"
  | "scenarios:run"
  | "scenarios:apply"
  | "marketplace:search"
  | "marketplace:invite"
  | "import:run"
  | "export:run"
  | "analytics:view"
  | "team:manage"
  | "locations:assign"
  | "billing:manage"
  | "settings:manage"
  | "roster:view"
  | "roster:edit"
  | "roster:publish"
  | "requests:submit"
  | "requests:approve"
  | "offers:issue"
  | "contracts:issue"
  | "employees:view"
  | "employees:edit"
  | "employees:offboard"
  | "employees:manage_access"
  | "onboarding:review"
  | "timesheets:create"
  | "timesheets:approve"
  | "payroll:view"
  | "payroll:manage_data"
  | "payroll:calculate"
  | "payroll:approve"
  | "payroll:export_aba"
  | "payroll:report";

export const ALL_PERMISSIONS: Permission[] = [
  "jobs:create",
  "jobs:edit",
  "jobs:publish",
  "applications:view",
  "applications:move",
  "applications:move_sensitive",
  "applications:override",
  "notes:write",
  "clarifications:send",
  "interviews:manage",
  "feedback:write",
  "scenarios:run",
  "scenarios:apply",
  "marketplace:search",
  "marketplace:invite",
  "import:run",
  "export:run",
  "analytics:view",
  "team:manage",
  "locations:assign",
  "billing:manage",
  "settings:manage",
  "roster:view",
  "roster:edit",
  "roster:publish",
  "requests:submit",
  "requests:approve",
  "offers:issue",
  "contracts:issue",
  "employees:view",
  "employees:edit",
  "employees:offboard",
  "employees:manage_access",
  "onboarding:review",
  "timesheets:create",
  "timesheets:approve",
  "payroll:view",
  "payroll:manage_data",
  "payroll:calculate",
  "payroll:approve",
  "payroll:export_aba",
  "payroll:report",
];

/** Full access is everything except changing the plan and payment details, which stays with the account owner unless a set adds it. */
export const FULL_ACCESS_PERMISSIONS: Permission[] = ALL_PERMISSIONS.filter((p) => p !== "billing:manage");

/**
 * Default role → permission mapping. The built-in permission sets start from
 * these, and app.role_permissions() in supabase/migrations mirrors them.
 */
/**
 * Built-in role defaults are explicit allowlists — never “all permissions minus exclusions”.
 * Custom permission sets may still grant more; assigners cannot grant authority they lack.
 */
export const ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: FULL_ACCESS_PERMISSIONS,
  /** Hiring across jobs: pipeline, marketplace, offers/contracts. No roster ops, timesheets, employee admin, or payroll. */
  recruiter: [
    "jobs:create",
    "jobs:edit",
    "jobs:publish",
    "applications:view",
    "applications:move",
    "applications:move_sensitive",
    "applications:override",
    "notes:write",
    "clarifications:send",
    "interviews:manage",
    "feedback:write",
    "scenarios:run",
    "marketplace:search",
    "marketplace:invite",
    "import:run",
    "export:run",
    "analytics:view",
    "requests:submit",
    "offers:issue",
    "contracts:issue",
    "employees:view",
  ],
  /** Assigned jobs only (enforced via assignedJobsOnly). No timesheet/payroll/employee-admin powers. */
  hiring_manager: [
    "jobs:create",
    "jobs:edit",
    "jobs:publish",
    "applications:view",
    "applications:move",
    "notes:write",
    "feedback:write",
    "interviews:manage",
    "scenarios:run",
    "analytics:view",
    "requests:submit",
    "employees:view",
  ],
};

export function roleCan(role: OrgRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const PERMISSION_LABELS: Record<Permission, string> = {
  "jobs:create": "Create jobs",
  "jobs:edit": "Edit jobs, requirements and application forms",
  "jobs:publish": "Publish, pause and close jobs",
  "applications:view": "View applications and candidates",
  "applications:move": "Move candidates through the pipeline",
  "applications:move_sensitive": "Move candidates to offer or hired",
  "applications:override": "Override match results",
  "notes:write": "Write private notes",
  "clarifications:send": "Send clarification questions",
  "interviews:manage": "Schedule and manage interviews",
  "feedback:write": "Give interview feedback",
  "scenarios:run": "Run hiring scenarios",
  "scenarios:apply": "Apply scenarios to live jobs",
  "marketplace:search": "Search the talent pool",
  "marketplace:invite": "Invite candidates from the talent pool",
  "import:run": "Import candidates",
  "export:run": "Export data",
  "analytics:view": "View analytics",
  "team:manage": "Manage team members and permission sets",
  "locations:assign": "Change the locations team members can access",
  "billing:manage": "Change the plan and payment details",
  "settings:manage": "Manage organisation settings",
  "roster:view": "View roster, shifts and coverage gaps",
  "roster:edit": "Create and edit shifts and assignments",
  "roster:publish": "Publish roster changes",
  "requests:submit": "Submit recruitment requests",
  "requests:approve": "Approve recruitment requests (separate from submitting)",
  "offers:issue": "Issue, revise and withdraw offers",
  "contracts:issue": "Issue contracts from offers",
  "employees:view": "View employees and onboarding status",
  "employees:edit": "Edit employee profile and employment terms (non-payroll)",
  "employees:offboard": "End employment and archive team members with effective dates",
  "employees:manage_access": "Change team access and Workplace Manager permission sets",
  "onboarding:review": "Review onboarding tasks and evidence",
  "timesheets:create": "Create timesheets for employees in this organisation",
  "timesheets:approve": "Approve or return timesheets",
  "payroll:view": "View payroll readiness and pay runs (no bank/TFN details)",
  "payroll:manage_data": "Manage payroll profiles and rule packs",
  "payroll:calculate": "Calculate pay runs",
  "payroll:approve": "Approve and finalise pay runs",
  "payroll:export_aba": "Download ABA bank files (sensitive area)",
  "payroll:report": "Manage STP/super reporting status",
};

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "Jobs", permissions: ["jobs:create", "jobs:edit", "jobs:publish"] },
  {
    label: "Applications",
    permissions: ["applications:view", "applications:move", "applications:move_sensitive", "applications:override", "notes:write", "clarifications:send", "interviews:manage", "feedback:write"],
  },
  { label: "Candidates and talent pool", permissions: ["marketplace:search", "marketplace:invite", "import:run", "export:run"] },
  { label: "Planning and reports", permissions: ["scenarios:run", "scenarios:apply", "analytics:view"] },
  { label: "Team", permissions: ["team:manage", "locations:assign"] },
  { label: "Billing", permissions: ["billing:manage"] },
  { label: "Settings", permissions: ["settings:manage"] },
  { label: "Roster and requests", permissions: ["roster:view", "roster:edit", "roster:publish", "requests:submit", "requests:approve"] },
  { label: "Offers, contracts and onboarding", permissions: ["offers:issue", "contracts:issue", "onboarding:review", "timesheets:create", "timesheets:approve"] },
  { label: "Employees", permissions: ["employees:view", "employees:edit", "employees:offboard", "employees:manage_access"] },
  { label: "Payroll", permissions: ["payroll:view", "payroll:manage_data", "payroll:calculate", "payroll:approve", "payroll:export_aba", "payroll:report"] },
];

export const LEVEL_PRESETS: Record<PermissionLevel, { label: string; description: string; permissions: Permission[] }> = {
  standard: { label: "Standard", description: "Day-to-day hiring: jobs, reviewing applicants, interviews and feedback.", permissions: ROLE_PERMISSIONS.hiring_manager },
  enhanced: { label: "Enhanced", description: "Standard plus offers, clarifications, the talent pool, imports and exports.", permissions: ROLE_PERMISSIONS.recruiter },
  full: { label: "Full", description: "Everything except changing the plan and payment details.", permissions: FULL_ACCESS_PERMISSIONS },
};

export type BuiltInSetKey =
  | "full_access"
  | "recruiter"
  | "hiring_manager"
  | "workplace_manager"
  | "payroll_operator"
  | "payroll_approver"
  | "payroll_desk";

/**
 * Workplace oversight: draft roster, team directory, leave/timesheet decisions.
 * Publishing the roster and ending employment are explicit grants (not defaults).
 * No payroll money, billing, or access grants.
 */
export const WORKPLACE_MANAGER_PERMISSIONS: Permission[] = [
  "roster:view",
  "roster:edit",
  "requests:submit",
  "requests:approve",
  "employees:view",
  "employees:edit",
  "timesheets:approve",
  "timesheets:create",
  "onboarding:review",
  "analytics:view",
];

/** Payroll operator: setup, time review, prepare runs — not final approval by default. */
export const PAYROLL_OPERATOR_PERMISSIONS: Permission[] = [
  "employees:view",
  "timesheets:create",
  "timesheets:approve",
  "payroll:view",
  "payroll:manage_data",
  "payroll:calculate",
  "analytics:view",
];

/** Payroll approver: authorise and finalise (plus view). No hiring/billing/access admin. */
export const PAYROLL_APPROVER_PERMISSIONS: Permission[] = [
  "employees:view",
  "payroll:view",
  "payroll:approve",
  "payroll:export_aba",
  "payroll:report",
];

/**
 * Small-business combined payroll desk: prepare + approve in one set.
 * Product assigns one set per member — use this instead of stacking two sets.
 * Still no billing or team access administration.
 */
export const PAYROLL_DESK_PERMISSIONS: Permission[] = ALL_PERMISSIONS.filter(
  (p) => PAYROLL_OPERATOR_PERMISSIONS.includes(p) || PAYROLL_APPROVER_PERMISSIONS.includes(p),
);

export const BUILT_IN_SETS: Record<
  BuiltInSetKey,
  { name: string; description: string; level: PermissionLevel; permissions: Permission[]; assignedJobsOnly: boolean }
> = {
  full_access: {
    name: "Full access",
    description: "Everything except changing the plan and payment details.",
    level: "full",
    permissions: FULL_ACCESS_PERMISSIONS,
    assignedJobsOnly: false,
  },
  recruiter: {
    name: "Recruiter",
    description: "Runs hiring across all jobs: candidates, clarifications, interviews and the talent pool. No roster ops, timesheets or payroll.",
    level: "enhanced",
    permissions: ROLE_PERMISSIONS.recruiter,
    assignedJobsOnly: false,
  },
  hiring_manager: {
    name: "Hiring manager",
    description: "Only the jobs they're assigned to or create. Can publish jobs, review applicants and give feedback.",
    level: "standard",
    permissions: ROLE_PERMISSIONS.hiring_manager,
    assignedJobsOnly: true,
  },
  workplace_manager: {
    name: "Workplace manager",
    description:
      "Draft schedule, My Team directory, leave and timesheet oversight. Does not publish roster by default, end employment, approve pay runs, or manage billing.",
    level: "standard",
    permissions: WORKPLACE_MANAGER_PERMISSIONS,
    assignedJobsOnly: false,
  },
  payroll_operator: {
    name: "Payroll operator",
    description:
      "Payroll setup, timesheet review and pay-run calculation. Cannot finalise payroll, export ABA, manage billing or access.",
    level: "standard",
    permissions: PAYROLL_OPERATOR_PERMISSIONS,
    assignedJobsOnly: false,
  },
  payroll_approver: {
    name: "Payroll approver",
    description:
      "Review and finalise pay runs, plus payment export/reporting. Cannot change payroll setup data or manage hiring/billing/access.",
    level: "standard",
    permissions: PAYROLL_APPROVER_PERMISSIONS,
    assignedJobsOnly: false,
  },
  payroll_desk: {
    name: "Payroll desk",
    description:
      "Prepare and approve payroll in one set for small teams. Cannot manage billing or team access. Prefer separate operator/approver where duties must be split.",
    level: "enhanced",
    permissions: PAYROLL_DESK_PERMISSIONS,
    assignedJobsOnly: false,
  },
};

/** Plain-language capability lines for Access & permissions preview. */
export function describeEffectiveAccess(permissions: readonly Permission[]): {
  can: string[];
  cannot: string[];
} {
  const has = (p: Permission) => permissions.includes(p);
  const can: string[] = [];
  const cannot: string[] = [];
  if (has("roster:edit") && !has("roster:publish")) can.push("Draft schedules for permitted workplaces");
  if (has("roster:publish")) can.push("Publish roster changes");
  else cannot.push("Publish roster");
  if (has("timesheets:approve")) can.push("Approve timesheets");
  else cannot.push("Approve timesheets");
  if (has("payroll:view") || has("payroll:manage_data")) can.push("View payroll setup");
  else cannot.push("View pay / payroll setup");
  if (has("payroll:approve")) can.push("Approve and finalise payroll");
  else cannot.push("Approve payroll");
  if (has("employees:offboard")) can.push("End employment / offboard");
  else cannot.push("End employment");
  if (has("team:manage") || has("employees:manage_access")) can.push("Manage access");
  else cannot.push("Manage access");
  if (has("offers:issue")) can.push("Issue offers");
  if (has("marketplace:invite")) can.push("Invite from talent pool");
  return { can, cannot };
}

export function isFullAccess(permissions: readonly string[]): boolean {
  return FULL_ACCESS_PERMISSIONS.every((p) => permissions.includes(p));
}

/** Keeps known permissions only, in canonical order. */
export function normalisePermissions(permissions: readonly string[]): Permission[] {
  return ALL_PERMISSIONS.filter((p) => permissions.includes(p));
}
