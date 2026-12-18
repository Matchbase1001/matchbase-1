import "server-only";
import type { MemberLocations, OrgInvitation, OrgMember, PermissionSet } from "@/lib/domain/types";
import { mapMember, mapPermissionSet } from "@/server/auth/supabase-context";
import { dataMode } from "@/server/db/mode";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { serviceClient, userClient } from "@/server/supabase/clients";

/**
 * Team membership storage for both data modes.
 *
 * Live writes made by a manager go through the signed-in user's client, so
 * row level security still decides who may change the team. Accepting an
 * invitation uses the service client because the invitee is not a member yet;
 * the caller verifies the signed invite token and the invited email first.
 */

export interface TeamPerson {
  id: string;
  name: string;
  email: string;
}

export interface TeamSnapshot {
  members: OrgMember[];
  invitations: OrgInvitation[];
  permissionSets: PermissionSet[];
  people: Map<string, TeamPerson>;
}

const live = () => dataMode() !== "demo";

function fail(what: string, error: { message: string }): never {
  throw new StorageError(`Could not ${what}: ${error.message}`, "unavailable");
}

function locationsToRow(locations: MemberLocations | undefined): string[] | null {
  return !locations || locations === "all" ? null : locations;
}

function mapInvitation(row: Record<string, unknown>): OrgInvitation {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    email: String(row.email),
    role: row.role as OrgInvitation["role"],
    invitedBy: String(row.invited_by ?? ""),
    createdAt: String(row.created_at),
    status: row.status as OrgInvitation["status"],
    title: row.title ? String(row.title) : undefined,
    assignedJobIds: Array.isArray(row.assigned_job_ids) ? (row.assigned_job_ids as string[]) : [],
    permissionSetId: row.permission_set_id ? String(row.permission_set_id) : undefined,
    locations: Array.isArray(row.locations) ? (row.locations as string[]) : "all",
    authorisedRepresentative: Boolean(row.authorised_representative),
    phone: row.phone ? String(row.phone) : undefined,
    legalName: row.legal_name ? String(row.legal_name) : undefined,
  };
}

export async function loadTeam(orgId: string): Promise<TeamSnapshot> {
  if (!live()) {
    const state = db();
    return {
      members: state.members.filter((m) => m.orgId === orgId),
      invitations: state.orgInvitations.filter((i) => i.orgId === orgId && i.status === "pending"),
      permissionSets: (state.permissionSets ?? []).filter((s) => s.orgId === orgId),
      people: new Map(state.users.map((u) => [u.id, { id: u.id, name: u.name, email: u.email }])),
    };
  }
  const sb = await userClient();
  const [members, invitations, sets] = await Promise.all([
    sb.from("org_members").select("*").eq("org_id", orgId),
    sb.from("org_invitations").select("*").eq("org_id", orgId).eq("status", "pending"),
    sb.from("permission_sets").select("*").eq("org_id", orgId),
  ]);
  if (members.error) fail("load team members", members.error);
  if (invitations.error) fail("load invitations", invitations.error);
  if (sets.error) fail("load permission sets", sets.error);
  const memberList = (members.data ?? []).map((r) => mapMember(r as Record<string, unknown>));
  const ids = memberList.map((m) => m.userId);
  const { data: profiles, error } = ids.length ? await sb.from("profiles").select("id, name, email").in("id", ids) : { data: [], error: null };
  if (error) fail("load team profiles", error);
  return {
    members: memberList,
    invitations: (invitations.data ?? []).map((r) => mapInvitation(r as Record<string, unknown>)),
    permissionSets: (sets.data ?? []).map((r) => mapPermissionSet(r as Record<string, unknown>)),
    people: new Map(
      (profiles ?? []).map((p) => {
        const row = p as { id: string; name: string; email: string };
        return [row.id, { id: row.id, name: row.name, email: row.email }];
      }),
    ),
  };
}

/** Whether an account already exists for this email, and its id. Server-side check only. */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  const lower = email.toLowerCase();
  if (!live()) return db().users.find((u) => u.email.toLowerCase() === lower)?.id ?? null;
  const { data, error } = await serviceClient().from("profiles").select("id").ilike("email", lower).maybeSingle();
  if (error) fail("look up the account", error);
  return data ? String((data as { id: string }).id) : null;
}

export async function insertInvitation(inv: Omit<OrgInvitation, "id" | "createdAt" | "status"> & { id: string }): Promise<OrgInvitation> {
  if (!live()) {
    const row: OrgInvitation = { ...inv, createdAt: new Date().toISOString(), status: "pending" };
    db().orgInvitations.unshift(row);
    commit();
    return row;
  }
  const sb = await userClient();
  const { data, error } = await sb
    .from("org_invitations")
    .insert({
      org_id: inv.orgId,
      email: inv.email,
      role: inv.role,
      title: inv.title || null,
      assigned_job_ids: inv.assignedJobIds ?? [],
      invited_by: inv.invitedBy,
      permission_set_id: inv.permissionSetId ?? null,
      locations: locationsToRow(inv.locations),
      authorised_representative: !!inv.authorisedRepresentative,
      phone: inv.phone ?? null,
      legal_name: inv.legalName ?? null,
    })
    .select("*")
    .single();
  if (error) fail("save the invitation", error);
  const saved = mapInvitation(data as Record<string, unknown>);
  if (inv.passcodeHash) {
    // Passcode hashes live in a table no client role can read or write.
    const { error: pcErr } = await serviceClient().from("invitation_passcodes").insert({ invitation_id: saved.id, passcode_hash: inv.passcodeHash });
    if (pcErr) fail("save the invitation passcode", pcErr);
  }
  return saved;
}

export async function setInvitationStatus(orgId: string, invitationId: string, status: "revoked"): Promise<boolean> {
  if (!live()) {
    const inv = db().orgInvitations.find((i) => i.id === invitationId && i.orgId === orgId && i.status === "pending");
    if (!inv) return false;
    inv.status = status;
    commit();
    return true;
  }
  const sb = await userClient();
  const { data, error } = await sb.from("org_invitations").update({ status }).eq("id", invitationId).eq("org_id", orgId).eq("status", "pending").select("id");
  if (error) fail("update the invitation", error);
  return (data ?? []).length > 0;
}

export async function saveMember(m: OrgMember): Promise<void> {
  if (!live()) {
    commit();
    return;
  }
  const sb = await userClient();
  const { error } = await sb
    .from("org_members")
    .update({
      role: m.role,
      title: m.title,
      assigned_job_ids: m.assignedJobIds,
      permission_set_id: m.permissionSetId ?? null,
      locations: locationsToRow(m.locations),
      authorised_representative: !!m.authorisedRepresentative,
      phone: m.phone ?? null,
      legal_name: m.legalName ?? null,
    })
    .eq("id", m.id)
    .eq("org_id", m.orgId);
  if (error) fail("save the team member", error);
}

export async function deleteMember(orgId: string, memberId: string): Promise<void> {
  if (!live()) {
    const state = db();
    state.members = state.members.filter((m) => !(m.id === memberId && m.orgId === orgId));
    commit();
    return;
  }
  const sb = await userClient();
  const { error } = await sb.from("org_members").delete().eq("id", memberId).eq("org_id", orgId);
  if (error) fail("remove the team member", error);
}

/** A pending invitation by id, for the join page and acceptance. */
export async function getPendingInvitation(invitationId: string): Promise<(OrgInvitation & { orgName: string; invitedByName: string; accessName?: string }) | null> {
  if (!live()) {
    const state = db();
    const inv = state.orgInvitations.find((i) => i.id === invitationId && i.status === "pending");
    const org = inv ? state.organisations.find((o) => o.id === inv.orgId) : undefined;
    if (!inv || !org) return null;
    return {
      ...inv,
      orgName: org.name,
      invitedByName: state.users.find((u) => u.id === inv.invitedBy)?.name ?? "Your team",
      accessName: (state.permissionSets ?? []).find((s) => s.id === inv.permissionSetId)?.name,
    };
  }
  const sb = serviceClient();
  const { data, error } = await sb.from("org_invitations").select("*, organisations(name)").eq("id", invitationId).eq("status", "pending").maybeSingle();
  if (error) fail("load the invitation", error);
  if (!data) return null;
  const row = data as Record<string, unknown> & { organisations?: { name?: string } | null; expires_at?: string };
  if (row.expires_at && Date.parse(row.expires_at) < Date.now()) return null;
  const inv = mapInvitation(row);
  const [{ data: inviter }, { data: set }, { data: pc }] = await Promise.all([
    inv.invitedBy ? sb.from("profiles").select("name").eq("id", inv.invitedBy).maybeSingle() : Promise.resolve({ data: null }),
    inv.permissionSetId ? sb.from("permission_sets").select("name").eq("id", inv.permissionSetId).maybeSingle() : Promise.resolve({ data: null }),
    sb.from("invitation_passcodes").select("passcode_hash").eq("invitation_id", inv.id).maybeSingle(),
  ]);
  return {
    ...inv,
    passcodeHash: pc ? String((pc as { passcode_hash: string }).passcode_hash) : undefined,
    orgName: row.organisations?.name ?? "your team",
    invitedByName: inviter ? String((inviter as { name: string }).name) : "Your team",
    accessName: set ? String((set as { name: string }).name) : undefined,
  };
}

/** Adds the invited person to the organisation and closes the invitation. Idempotent for an existing membership. */
export async function acceptInvitationMembership(inv: OrgInvitation, userId: string, member: Omit<OrgMember, "id" | "joinedAt">): Promise<void> {
  if (!live()) throw new Error("acceptInvitationMembership is for live mode; demo uses the store directly.");
  const sb = serviceClient();
  const { data: existing } = await sb.from("org_members").select("id").eq("org_id", inv.orgId).eq("user_id", userId).maybeSingle();
  if (!existing) {
    const { data: created, error } = await sb
      .from("org_members")
      .insert({
        org_id: member.orgId,
        user_id: userId,
        role: member.role,
        title: member.title,
        assigned_job_ids: member.assignedJobIds,
        permission_set_id: member.permissionSetId ?? null,
        locations: locationsToRow(member.locations),
        authorised_representative: !!member.authorisedRepresentative,
        phone: member.phone ?? null,
        legal_name: member.legalName ?? null,
      })
      .select("id")
      .single();
    if (error) fail("add you to the team", error);
    if (inv.passcodeHash) {
      await sb.from("member_passcodes").upsert({ member_id: String((created as { id: string }).id), passcode_hash: inv.passcodeHash, updated_at: new Date().toISOString() });
    }
  }
  const { error: closeErr } = await sb.from("org_invitations").update({ status: "accepted" }).eq("id", inv.id);
  if (closeErr) fail("close the invitation", closeErr);
  await sb.from("invitation_passcodes").delete().eq("invitation_id", inv.id);
}

/** Adds the member's passcode state (server-only table) to their own membership records. */
export async function attachPasscodes(members: OrgMember[]): Promise<void> {
  if (!live() || !members.length) return;
  const { data, error } = await serviceClient()
    .from("member_passcodes")
    .select("*")
    .in(
      "member_id",
      members.map((m) => m.id),
    );
  if (error) fail("load passcodes", error);
  const byMember = new Map((data ?? []).map((r) => [String((r as { member_id: string }).member_id), r as Record<string, unknown>]));
  for (const m of members) {
    const row = byMember.get(m.id);
    if (!row) continue;
    m.passcodeHash = String(row.passcode_hash);
    m.passcodeUpdatedAt = String(row.updated_at);
    m.passcodeFailures = Number(row.failures ?? 0);
    m.passcodeLockedUntil = row.locked_until ? String(row.locked_until) : undefined;
  }
}

/** Saves a member's passcode, failures and lock. A cleared hash removes the stored passcode. */
export async function persistMemberPasscode(m: OrgMember): Promise<void> {
  if (!live()) {
    commit();
    return;
  }
  const sb = serviceClient();
  if (!m.passcodeHash) {
    const { error } = await sb.from("member_passcodes").delete().eq("member_id", m.id);
    if (error) fail("reset the passcode", error);
    return;
  }
  const { error } = await sb.from("member_passcodes").upsert({
    member_id: m.id,
    passcode_hash: m.passcodeHash,
    failures: m.passcodeFailures ?? 0,
    locked_until: m.passcodeLockedUntil ?? null,
    updated_at: m.passcodeUpdatedAt ?? new Date().toISOString(),
  });
  if (error) fail("save the passcode", error);
}

/** Checks a live account password without changing the current session. */
export async function verifyLivePassword(email: string, password: string): Promise<boolean> {
  const { createClient } = await import("@supabase/supabase-js");
  const { env } = await import("@/config/env");
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return false;
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  // The throwaway client keeps nothing; signing it out would end the person's other sessions too.
  const { error } = await sb.auth.signInWithPassword({ email, password });
  return !error;
}
