import {
  FULL_ACCESS_PERMISSIONS,
  normalisePermissions,
  type Permission,
} from "./permissions";

/**
 * Catalog version for built-in permission-set defaults.
 * v1 = pre-allowlist (recruiter/HM included roster/timesheet powers).
 * v2 = 20261104000006 allowlists (narrowed recruiter/HM; WM without publish/offboard).
 * v3 = payroll operator/approver presets registered.
 */
export const BUILT_IN_DEFAULTS_VERSION = 3;

/** Sorted fingerprint of a permission list (canonical order). */
export function permissionFingerprint(permissions: readonly string[]): string {
  return normalisePermissions(permissions).join("|");
}

export function fingerprintsEqual(a: readonly string[], b: readonly string[]): boolean {
  return permissionFingerprint(a) === permissionFingerprint(b);
}

/**
 * Historical built-in defaults at catalog v1 (before migration 0006).
 * Used only to detect untouched defaults — never grant these again.
 */
export const HISTORICAL_BUILT_IN_PERMISSIONS_V1: Record<
  "full_access" | "recruiter" | "hiring_manager" | "workplace_manager",
  { permissions: Permission[]; assignedJobsOnly: boolean }
> = {
  full_access: {
    permissions: [...FULL_ACCESS_PERMISSIONS],
    assignedJobsOnly: false,
  },
  recruiter: {
    permissions: [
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
      "roster:view",
      "roster:edit",
      "requests:submit",
      "offers:issue",
      "contracts:issue",
      "employees:view",
      "timesheets:create",
    ],
    assignedJobsOnly: false,
  },
  hiring_manager: {
    permissions: [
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
      "roster:view",
      "requests:submit",
      "employees:view",
      "timesheets:approve",
    ],
    assignedJobsOnly: true,
  },
  workplace_manager: {
    permissions: [
      "roster:view",
      "roster:edit",
      "employees:view",
      "employees:edit",
      "employees:offboard",
      "timesheets:approve",
      "timesheets:create",
      "onboarding:review",
      "analytics:view",
    ],
    assignedJobsOnly: false,
  },
};

/** Intermediate WM default that already had requests powers but still included offboard. */
export const HISTORICAL_WORKPLACE_MANAGER_WITH_REQUESTS: Permission[] = [
  "roster:view",
  "roster:edit",
  "requests:submit",
  "requests:approve",
  "employees:view",
  "employees:edit",
  "employees:offboard",
  "timesheets:approve",
  "timesheets:create",
  "onboarding:review",
  "analytics:view",
];
