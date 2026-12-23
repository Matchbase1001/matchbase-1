import "server-only";
import type { WorkspaceInvite } from "@/lib/domain/workforce";
import { decodeWorkspaceInviteToken } from "@/lib/workforce/workspace-invite-token";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { ensurePreviewDemoOverlay } from "@/server/demo/preview-overlay";
import { serviceClient } from "@/server/supabase/clients";
import { StorageError } from "@/server/db/errors";

function inviteFromToken(token: string): WorkspaceInvite | null {
  const payload = decodeWorkspaceInviteToken(token);
  if (!payload) return null;
  return {
    id: `winv_${token.slice(-16)}`,
    orgId: payload.orgId,
    workplaceId: payload.workplaceId,
    token,
    roleTitle: payload.roleTitle || "Team member",
    message: payload.message || "",
    status: "pending",
    sentBy: payload.sentBy,
    createdAt: payload.createdAt,
    version: 1,
    orgName: payload.orgName,
    workplaceLabel: payload.workplaceLabel,
  };
}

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
    await ensurePreviewDemoOverlay();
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
    await ensurePreviewDemoOverlay();
    return invitesOf().find((invite) => invite.token === token) ?? inviteFromToken(token);
  }
  const sb = serviceClient();
  const { data, error } = await sb.from("workspace_invites").select("*").eq("token", token).maybeSingle();
  if (error) throw new StorageError(`Failed to load workspace invite: ${error.message}`, "unavailable", { cause: error });
  return data ? rowToInvite(data as Record<string, unknown>) : inviteFromToken(token);
}

export async function saveWorkspaceInvite(invite: WorkspaceInvite): Promise<void> {
  if (dataMode() === "demo") {
    const list = invitesOf();
    const index = list.findIndex((item) => item.id === invite.id);
    if (index >= 0) list[index] = invite;
    else list.unshift(invite);
    commit();
    const { persistPreviewDemoOverlay } = await import("@/server/demo/preview-overlay");
    try {
      await persistPreviewDemoOverlay(db());
    } catch {
      throw new StorageError("Could not save the workspace invite.", "unavailable");
    }
    return;
  }
  const sb = serviceClient();
  const { error } = await sb.from("workspace_invites").upsert(inviteToRow(invite), { onConflict: "id" });
  if (error) throw new StorageError(`Failed to save workspace invite: ${error.message}`, "unavailable", { cause: error });
}

export function effectiveWorkspaceInviteStatus(invite: WorkspaceInvite, atIso = new Date().toISOString()): WorkspaceInvite["status"] {
  if (invite.status === "joined" || invite.joinedAt || invite.employmentId) return "joined";
  if ((invite.status === "pending" || invite.status === "accepted") && invite.expiresAt && invite.expiresAt <= atIso) return "expired";
  return invite.status;
}
