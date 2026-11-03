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
export const ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: FULL_ACCESS_PERMISSIONS,
  recruiter: ALL_PERMISSIONS.filter(
    (p) =>
      ![
        "billing:manage",
        "team:manage",
        "locations:assign",
        "settings:manage",
        "scenarios:apply",
        "requests:approve",
        "roster:publish",
        "employees:edit",
        "employees:offboard",
        "employees:manage_access",
        "onboarding:review",
        "timesheets:approve",
        "payroll:view",
        "payroll:manage_data",
        "payroll:calculate",
        "payroll:approve",
        "payroll:export_aba",
        "payroll:report",
      ].includes(p),
  ),
  hiring_manager: ["jobs:create", "jobs:edit", "jobs:publish", "applications:view", "applications:move", "notes:write", "feedback:write", "interviews:manage", "scenarios:run", "analytics:view", "roster:view", "requests:submit", "employees:view", "timesheets:approve"],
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

export type BuiltInSetKey = "full_access" | "recruiter" | "hiring_manager" | "workplace_manager";

/** Workplace oversight: roster, team directory, leave/timesheet decisions — not payroll money, billing, or access grants. */
export const WORKPLACE_MANAGER_PERMISSIONS: Permission[] = [
  "roster:view",
  "roster:edit",
  "employees:view",
  "employees:edit",
  "employees:offboard",
  "timesheets:approve",
  "timesheets:create",
  "onboarding:review",
  "analytics:view",
];

export const BUILT_IN_SETS: Record<BuiltInSetKey, { name: string; description: string; level: PermissionLevel; permissions: Permission[]; assignedJobsOnly: boolean }> = {
  full_access: { name: "Full access", description: "Everything except changing the plan and payment details.", level: "full", permissions: FULL_ACCESS_PERMISSIONS, assignedJobsOnly: false },
  recruiter: { name: "Recruiter", description: "Runs hiring across all jobs: candidates, clarifications, interviews and the talent pool.", level: "enhanced", permissions: ROLE_PERMISSIONS.recruiter, assignedJobsOnly: false },
  hiring_manager: {
    name: "Hiring manager",
    description: "Only the jobs they're assigned to or create. Can publish jobs, review applicants and give feedback.",
    level: "standard",
    permissions: ROLE_PERMISSIONS.hiring_manager,
    assignedJobsOnly: true,
  },
  workplace_manager: {
    name: "Workplace manager",
    description: "Schedule, My Team directory, leave and timesheet oversight. Does not approve pay runs or manage billing.",
    level: "standard",
    permissions: WORKPLACE_MANAGER_PERMISSIONS,
    assignedJobsOnly: false,
  },
};

export function isFullAccess(permissions: readonly string[]): boolean {
  return FULL_ACCESS_PERMISSIONS.every((p) => permissions.includes(p));
}

/** Keeps known permissions only, in canonical order. */
export function normalisePermissions(permissions: readonly string[]): Permission[] {
  return ALL_PERMISSIONS.filter((p) => permissions.includes(p));
}
