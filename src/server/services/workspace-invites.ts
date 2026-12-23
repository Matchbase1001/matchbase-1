import "server-only";
import type { WorkspaceInvite } from "@/lib/domain/workforce";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";
import { StorageError } from "@/server/db/errors";

function invitesOf() {
  const state = db();
  state.workspaceInvites ??= [];
  return state.workspaceInvites;
}

function rowToInvite(row: Record<string, unknown>): WorkspaceInvite {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    workplaceId: String(row.workplace_id),
    token: String(row.token),
    roleTitle: String(row.role_title ?? "Team member"),
    message: String(row.message ?? ""),
    status: row.status as WorkspaceInvite["status"],
    sentBy: String(row.sent_by),
    createdAt: String(row.created_at),
    expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    acceptedAt: row.accepted_at ? String(row.accepted_at) : undefined,
    acceptedUserId: row.accepted_user_id ? String(row.accepted_user_id) : undefined,
    declinedAt: row.declined_at ? String(row.declined_at) : undefined,
    joinedAt: row.joined_at ? String(row.joined_at) : undefined,
    employmentId: row.employment_id ? String(row.employment_id) : undefined,
    version: Number(row.version ?? 1),
  };
}

function inviteToRow(invite: WorkspaceInvite) {
  return {
    id: invite.id,
    org_id: invite.orgId,
    workplace_id: invite.workplaceId,
    token: invite.token,
    role_title: invite.roleTitle,
    message: invite.message,
    status: invite.status,
    sent_by: invite.sentBy,
    expires_at: invite.expiresAt ?? null,
    accepted_at: invite.acceptedAt ?? null,
    accepted_user_id: invite.acceptedUserId ?? null,
    declined_at: invite.declinedAt ?? null,
    joined_at: invite.joinedAt ?? null,
    employment_id: invite.employmentId ?? null,
    version: invite.version,
    created_at: invite.createdAt,
  };
}

export async function listWorkspaceInvites(orgId: string, workplaceId?: string): Promise<WorkspaceInvite[]> {
  if (dataMode() === "demo") {
    return invitesOf().filter((invite) => invite.orgId === orgId && (!workplaceId || invite.workplaceId === workplaceId));
  }
  const sb = serviceClient();
  let query = sb.from("workspace_invites").select("*").eq("org_id", orgId);
  if (workplaceId) query = query.eq("workplace_id", workplaceId);
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) throw new StorageError(`Failed to load workspace invites: ${error.message}`, "unavailable", { cause: error });
  return (data ?? []).map((row) => rowToInvite(row as Record<string, unknown>));
}

export async function getWorkspaceInviteByToken(token: string): Promise<WorkspaceInvite | null> {
  if (dataMode() === "demo") {
    return invitesOf().find((invite) => invite.token === token) ?? null;
  }
  const sb = serviceClient();
  const { data, error } = await sb.from("workspace_invites").select("*").eq("token", token).maybeSingle();
  if (error) throw new StorageError(`Failed to load workspace invite: ${error.message}`, "unavailable", { cause: error });
  return data ? rowToInvite(data as Record<string, unknown>) : null;
}

export async function saveWorkspaceInvite(invite: WorkspaceInvite): Promise<void> {
  if (dataMode() === "demo") {
    const list = invitesOf();
    const index = list.findIndex((item) => item.id === invite.id);
    if (index >= 0) list[index] = invite;
    else list.unshift(invite);
    commit();
    return;
  }
  const sb = serviceClient();
  const { error } = await sb.from("workspace_invites").upsert(inviteToRow(invite), { onConflict: "id" });
  if (error) throw new StorageError(`Failed to save workspace invite: ${error.message}`, "unavailable", { cause: error });
}

export function effectiveWorkspaceInviteStatus(invite: WorkspaceInvite, atIso = new Date().toISOString()): WorkspaceInvite["status"] {
  if ((invite.status === "pending" || invite.status === "accepted") && invite.expiresAt && invite.expiresAt <= atIso) return "expired";
  return invite.status;
}
