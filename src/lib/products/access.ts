import type { Permission } from "@/lib/access/permissions";
import type { Organisation, OrganisationSettings } from "@/lib/domain/types";
import type { ProductEntitlements, ProductId } from "./types";

/**
 * Permissions that imply Matchbase Hiring membership access for a person.
 * Entitlements still gate the org; this gates the individual.
 */
export const HIRING_MEMBER_PERMISSIONS: readonly Permission[] = [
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
  "offers:issue",
  "contracts:issue",
] as const;

/**
 * Permissions that imply Teams → Manage team (employer workplace ops).
 * Employment alone never grants this.
 */
export const TEAMS_MANAGE_PERMISSIONS: readonly Permission[] = [
  "roster:view",
  "roster:edit",
  "roster:publish",
  "requests:approve",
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
] as const;

/**
 * Commercial product SKUs are unresolved. Until mapped, every organisation
 * keeps both products enabled so current paid access is not silently removed.
 * Settings may explicitly disable a product for demos / staged cutovers.
 *
 * See docs/PRODUCT_ROUTE_MAP.md.
 */
export function orgProductEntitlements(org: Pick<Organisation, "settings"> | OrganisationSettings | null | undefined): ProductEntitlements {
  const settings = org && "settings" in org ? org.settings : (org as OrganisationSettings | null | undefined);
  const configured = settings?.enabledProducts;
  return {
    hiring: configured?.hiring !== false,
    teams: configured?.teams !== false,
  };
}

export function memberHasHiringAccess(permissions: readonly string[]): boolean {
  return HIRING_MEMBER_PERMISSIONS.some((p) => permissions.includes(p));
}

export function memberHasTeamsManageAccess(permissions: readonly string[]): boolean {
  return TEAMS_MANAGE_PERMISSIONS.some((p) => permissions.includes(p));
}

export function productsAvailableToMember(input: {
  entitlements: ProductEntitlements;
  permissions: readonly string[];
}): ProductId[] {
  const out: ProductId[] = [];
  if (input.entitlements.hiring && memberHasHiringAccess(input.permissions)) out.push("hiring");
  if (input.entitlements.teams && memberHasTeamsManageAccess(input.permissions)) out.push("teams");
  return out;
}

export function isValidProductPreference(pref: string | null | undefined, available: readonly ProductId[]): pref is ProductId {
  return pref === "hiring" || pref === "teams" ? available.includes(pref) : false;
}

/** Prefer stored product when still valid; otherwise first available; never invent access. */
export function resolvePreferredProduct(available: readonly ProductId[], stored: string | null | undefined): ProductId | null {
  if (available.length === 0) return null;
  if (isValidProductPreference(stored, available)) return stored;
  return available[0] ?? null;
}
