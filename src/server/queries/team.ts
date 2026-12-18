import "server-only";
import { isFullAccess } from "@/lib/access/permissions";
import type { PermissionSet } from "@/lib/domain/types";
import { LOCATION_PRESETS } from "@/lib/jobs/details";
import { ensureBuiltInSets } from "@/server/demo/access-backfill";
import { commit, db } from "@/server/demo/store";

const BUILT_IN_ORDER = ["full_access", "recruiter", "hiring_manager"];

/** The organisation's permission sets, built-in first. Creates the built-in sets for organisations that don't have them yet. */
export function orgPermissionSets(orgId: string): PermissionSet[] {
  const state = db();
  const before = state.permissionSets.length;
  ensureBuiltInSets(state, orgId);
  if (state.permissionSets.length !== before) commit();
  return state.permissionSets
    .filter((s) => s.orgId === orgId)
    .sort((a, b) => {
      const ai = a.builtIn ? BUILT_IN_ORDER.indexOf(a.builtIn) : 99;
      const bi = b.builtIn ? BUILT_IN_ORDER.indexOf(b.builtIn) : 99;
      return ai - bi || a.name.localeCompare(b.name);
    });
}

/** Cities team members can be limited to: the preset locations plus wherever the organisation has jobs. */
/** Pass the organisation's jobs and members on the live site; without them the demo store is read. */
export function locationOptions(orgId: string, source?: { jobs: { orgId: string; location: { city: string } }[]; members: { orgId: string; locations?: "all" | string[] }[] }): string[] {
  const state = source ?? db();
  const cities = new Set<string>(LOCATION_PRESETS.map((l) => l.city));
  for (const j of state.jobs) if (j.orgId === orgId) cities.add(j.location.city);
  for (const m of state.members) if (m.orgId === orgId && Array.isArray(m.locations)) m.locations.forEach((l) => cities.add(l));
  return [...cities].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

export interface SetOption {
  id: string;
  name: string;
  description: string;
  assignedJobsOnly: boolean;
  fullAccess: boolean;
  permissions: string[];
}

export function toSetOption(s: PermissionSet): SetOption {
  return { id: s.id, name: s.name, description: s.description, assignedJobsOnly: s.assignedJobsOnly, fullAccess: isFullAccess(s.permissions), permissions: s.permissions };
}
