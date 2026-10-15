"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { roleForSet } from "@/lib/access/member-access";
import { isFullAccess, normalisePermissions, type Permission } from "@/lib/access/permissions";
import { requireSensitive } from "@/server/auth/passcode";
import type { EmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { orgPermissionSets } from "@/server/queries/team";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

export interface PermissionSetInput {
  name: string;
  description: string;
  level: "standard" | "enhanced" | "full";
  permissions: string[];
  assignedJobsOnly: boolean;
}

const SetSchema = z.object({
  name: z.string().trim().min(2, "Give the permission set a name.").max(40),
  description: z.string().trim().max(160),
  level: z.enum(["standard", "enhanced", "full"]),
  permissions: z.array(z.string()).max(50),
  assignedJobsOnly: z.boolean(),
});

function assertCanGrant(ctx: EmployerContext, permissions: string[]) {
  if (ctx.access.isOwner) return;
  if (permissions.includes("billing:manage")) throw new UserFacingError("Only an account owner can create or change a permission set that includes billing.");
  if (permissions.some((p) => !ctx.can(p as Permission))) throw new UserFacingError("You can't grant permissions you don't have yourself.");
}

/** Keeps members' legacy role and authorised representative status in line with their set. */
function syncMembers(setId: string) {
  const state = db();
  const set = state.permissionSets.find((s) => s.id === setId);
  if (!set) return 0;
  const full = isFullAccess(set.permissions);
  const members = state.members.filter((m) => m.permissionSetId === setId && m.role !== "owner");
  for (const m of members) {
    const wasFull = m.role === "admin";
    m.role = roleForSet(set);
    if (full) m.authorisedRepresentative = true;
    else if (wasFull) m.authorisedRepresentative = false;
    if (!set.assignedJobsOnly) m.assignedJobIds = [];
  }
  return members.length;
}

export async function savePermissionSet(id: string | null, input: PermissionSetInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const v = SetSchema.parse(input);
    const permissions = normalisePermissions(v.permissions);
    if (permissions.length === 0) throw new UserFacingError("Choose at least one permission.");
    const sets = orgPermissionSets(ctx.org.id);
    if (sets.some((s) => s.id !== id && s.name.toLowerCase() === v.name.toLowerCase())) throw new UserFacingError("There's already a permission set with that name.");
    assertCanGrant(ctx, permissions);

    if (id) {
      const set = sets.find((s) => s.id === id);
      if (!set) throw new UserFacingError("Permission set not found.");
      if (set.builtIn === "full_access") throw new UserFacingError("Full access can't be edited. Create a new permission set instead.");
      assertCanGrant(ctx, set.permissions);
      set.name = set.builtIn ? set.name : v.name;
      set.description = v.description;
      set.level = v.level;
      set.permissions = permissions;
      set.assignedJobsOnly = v.assignedJobsOnly;
      const affected = syncMembers(set.id);
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_updated", targetType: "permission_set", targetId: set.id, detail: `${set.name} (${affected} member${affected === 1 ? "" : "s"})` });
      commit();
      revalidatePath("/employer", "layout");
      return { id: set.id };
    }

    const set = { id: newId("pset"), orgId: ctx.org.id, name: v.name, description: v.description, level: v.level, permissions, assignedJobsOnly: v.assignedJobsOnly, createdAt: new Date().toISOString() };
    db().permissionSets.push(set);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_created", targetType: "permission_set", targetId: set.id, detail: set.name });
    commit();
    revalidatePath("/employer/team", "layout");
    return { id: set.id };
  });
}

export async function deletePermissionSet(id: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const state = db();
    const set = state.permissionSets.find((s) => s.id === id && s.orgId === ctx.org.id);
    if (!set) throw new UserFacingError("Permission set not found.");
    if (set.builtIn) throw new UserFacingError("Built-in permission sets can't be deleted.");
    assertCanGrant(ctx, set.permissions);
    const inUse = state.members.filter((m) => m.permissionSetId === id).length + state.orgInvitations.filter((i) => i.permissionSetId === id && i.status === "pending").length;
    if (inUse) throw new UserFacingError(`${inUse} ${inUse === 1 ? "person uses" : "people use"} this permission set. Move them to another set first.`);
    state.permissionSets = state.permissionSets.filter((s) => s.id !== id);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.permission_set_deleted", targetType: "permission_set", targetId: id, detail: set.name });
    commit();
    revalidatePath("/employer/team", "layout");
    return undefined;
  });
}
