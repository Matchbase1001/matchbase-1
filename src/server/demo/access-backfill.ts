import "server-only";
import { builtInKeyForRole, roleForSet } from "@/lib/access/member-access";
import { BUILT_IN_SETS, isFullAccess, type BuiltInSetKey } from "@/lib/access/permissions";
import type { PermissionSet } from "@/lib/domain/types";
import { hashPassword } from "@/server/auth/password";
import type { DemoState } from "./state";

export interface DemoMemberProfile {
  passcode: string;
  phone: string;
  legalName: string;
}

export function builtInSetId(orgId: string, key: BuiltInSetKey) {
  return `pset_${orgId}_${key}`;
}

export function ensureBuiltInSets(state: DemoState, orgId: string, now = new Date().toISOString()) {
  for (const key of Object.keys(BUILT_IN_SETS) as BuiltInSetKey[]) {
    const id = builtInSetId(orgId, key);
    if (state.permissionSets.some((s) => s.id === id)) continue;
    const def = BUILT_IN_SETS[key];
    const set: PermissionSet = { id, orgId, name: def.name, description: def.description, level: def.level, permissions: [...def.permissions], assignedJobsOnly: def.assignedJobsOnly, builtIn: key, createdAt: now };
    state.permissionSets.push(set);
  }
}

/**
 * Brings data saved before permission sets existed up to date without
 * reseeding: built-in sets per organisation, each member on the set matching
 * their old role, all locations, and Full access members as authorised
 * representatives. Access is unchanged until someone edits it.
 */
export function ensureAccessModel(state: DemoState, demoProfiles: Record<string, DemoMemberProfile> = {}): DemoState {
  state.permissionSets ??= [];
  const now = new Date().toISOString();
  for (const org of state.organisations) ensureBuiltInSets(state, org.id, now);
  for (const m of state.members) {
    if (m.role !== "owner" && !m.permissionSetId) {
      m.permissionSetId = builtInSetId(m.orgId, builtInKeyForRole(m.role)!);
    }
    if (m.role !== "owner") {
      const set = state.permissionSets.find((s) => s.id === m.permissionSetId);
      if (set) {
        m.role = roleForSet(set);
        if (isFullAccess(set.permissions)) m.authorisedRepresentative = true;
      }
    } else {
      m.authorisedRepresentative = true;
    }
    m.locations ??= "all";
    m.authorisedRepresentative ??= false;
    const user = state.users.find((u) => u.id === m.userId);
    const profile = user?.isDemo ? demoProfiles[m.userId] : undefined;
    if (profile) {
      m.phone ??= profile.phone;
      m.legalName ??= profile.legalName;
      if (!m.passcodeHash) {
        m.passcodeHash = hashPassword(profile.passcode);
        m.passcodeUpdatedAt = now;
      }
    }
  }
  for (const inv of state.orgInvitations) {
    if (inv.role !== "owner" && !inv.permissionSetId) inv.permissionSetId = builtInSetId(inv.orgId, builtInKeyForRole(inv.role)!);
    inv.locations ??= "all";
  }
  return state;
}
