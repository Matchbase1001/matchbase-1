import type { OrgRole } from "@/lib/domain/types";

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
  | "workforce:run"
  | "marketplace:search"
  | "marketplace:invite"
  | "import:run"
  | "export:run"
  | "analytics:view"
  | "team:manage"
  | "billing:manage"
  | "settings:manage";

const ALL: Permission[] = [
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
  "workforce:run",
  "marketplace:search",
  "marketplace:invite",
  "import:run",
  "export:run",
  "analytics:view",
  "team:manage",
  "billing:manage",
  "settings:manage",
];

/**
 * Default role → permission mapping. Stored per organisation in Supabase mode
 * (organisation_settings.role_permissions) so it can be customised on Enterprise.
 */
export const ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== "billing:manage"),
  recruiter: ALL.filter((p) => !["billing:manage", "team:manage", "settings:manage", "scenarios:apply"].includes(p)),
  hiring_manager: ["applications:view", "applications:move", "notes:write", "feedback:write", "interviews:manage", "scenarios:run", "workforce:run", "analytics:view"],
};

export function roleCan(role: OrgRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
