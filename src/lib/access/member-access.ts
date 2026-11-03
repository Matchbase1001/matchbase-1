import type { Job, MemberLocations, OrgMember, OrgRole, PermissionSet } from "@/lib/domain/types";
import { ALL_PERMISSIONS, BUILT_IN_SETS, isFullAccess, normalisePermissions, ROLE_PERMISSIONS, type BuiltInSetKey, type Permission } from "./permissions";

export interface MemberAccess {
  isOwner: boolean;
  /** "Account owner" or the permission set's name. */
  label: string;
  setId?: string;
  permissions: Permission[];
  fullAccess: boolean;
  assignedJobsOnly: boolean;
  locations: MemberLocations;
  authorisedRepresentative: boolean;
}

const BUILT_IN_FOR_ROLE: Record<Exclude<OrgRole, "owner">, BuiltInSetKey> = { admin: "full_access", recruiter: "recruiter", hiring_manager: "hiring_manager" };

export function builtInKeyForRole(role: OrgRole): BuiltInSetKey | undefined {
  return role === "owner" ? undefined : BUILT_IN_FOR_ROLE[role];
}

/** Legacy role kept in sync with a member's set, for notifications and the SQL policies. */
export function roleForSet(set: Pick<PermissionSet, "permissions" | "assignedJobsOnly" | "builtIn">): Exclude<OrgRole, "owner"> {
  if (isFullAccess(set.permissions)) return "admin";
  // Workplace / payroll built-ins share hiring_manager legacy role for SQL; effective permissions come from the set.
  if (
    set.builtIn === "workplace_manager" ||
    set.builtIn === "payroll_operator" ||
    set.builtIn === "payroll_approver" ||
    set.builtIn === "payroll_desk"
  ) {
    return "hiring_manager";
  }
  return set.assignedJobsOnly ? "hiring_manager" : "recruiter";
}

export function resolveAccess(member: OrgMember, sets: readonly PermissionSet[]): MemberAccess {
  const locations = member.locations ?? "all";
  if (member.role === "owner") {
    return { isOwner: true, label: "Account owner", permissions: ALL_PERMISSIONS, fullAccess: true, assignedJobsOnly: false, locations, authorisedRepresentative: true };
  }
  const set = sets.find((s) => s.id === member.permissionSetId && s.orgId === member.orgId);
  const fallback = BUILT_IN_SETS[BUILT_IN_FOR_ROLE[member.role]];
  const permissions = set ? normalisePermissions(set.permissions) : ROLE_PERMISSIONS[member.role];
  const fullAccess = isFullAccess(permissions);
  return {
    isOwner: false,
    label: set?.name ?? fallback.name,
    setId: set?.id,
    permissions,
    fullAccess,
    assignedJobsOnly: set ? set.assignedJobsOnly : fallback.assignedJobsOnly,
    locations,
    authorisedRepresentative: fullAccess || !!member.authorisedRepresentative,
  };
}

/** City a job is managed under for location access. */
export function jobLocation(job: Pick<Job, "location">): string {
  return job.location.city;
}

export function locationAllowed(locations: MemberLocations, city: string): boolean {
  return locations === "all" || locations.some((l) => l.toLowerCase() === city.trim().toLowerCase());
}

/** Whether a member can see a job of their own organisation: assignment for assigned-only sets, plus their locations. */
export function memberSeesJob(access: MemberAccess, member: Pick<OrgMember, "assignedJobIds">, job: Pick<Job, "id" | "location">): boolean {
  if (access.assignedJobsOnly && !member.assignedJobIds.includes(job.id)) return false;
  return locationAllowed(access.locations, jobLocation(job));
}

/** Locations `assigner` may hand out: anything if they have all locations, otherwise a subset of their own. */
export function locationsWithin(assigner: MemberLocations, requested: MemberLocations): boolean {
  if (assigner === "all") return true;
  if (requested === "all") return false;
  return requested.every((l) => locationAllowed(assigner, l));
}

export function describeLocations(locations: MemberLocations): string {
  if (locations === "all") return "All locations";
  if (locations.length === 0) return "No locations";
  return locations.join(", ");
}
