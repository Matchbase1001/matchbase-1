"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { assertJobAccess, canSeeJob, getEmployerContext, getSessionUser, requireEmployer } from "@/server/auth/session";
import {
  applyEdit,
  applyPin,
  applyReaction,
  applyUnsend,
  MAX_CHAT_FILES,
  MAX_MESSAGE_CHARS,
  messagePreview,
  type ChatAttachment,
  type MutableMessage,
} from "@/lib/chat/message";
import type { ChatMessage, Conversation } from "@/lib/domain/types";
import { MESSAGING_DENIAL } from "@/lib/chat/messaging-denial";
import { dataMode, getMessagingRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { ensureConversation, getConversation, listConversations } from "@/server/services/chat";
import { loadHiringChatContext, loadLatestApplication } from "@/server/queries/messaging-auth";
import {
  chatAttachmentFolderId,
  copyAuthorizedChatFile,
  deleteChatAttachment,
  storeAuthorizedChatUpload,
  UploadError,
} from "@/server/services/chat-attachments";
import { emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { markMessageNotificationsRead } from "./notifications";

function demoSideEffect(fn: () => void) {
  if (dataMode() === "demo") fn();
}

/** Opens the chat room for this application, creating it the first time. */
export async function openEmployerChat(formData: FormData): Promise<void> {
  const applicationId = String(formData.get("applicationId") ?? "");
  const ctx = await requireEmployer("applications:view");

  if (dataMode() === "demo") {
    const state = db();
    const app = state.applications.find((a) => a.id === applicationId && a.orgId === ctx.org.id);
    if (!app) notFound();
    assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === app.jobId),
    );
    await ensureConversation(ctx.org.id, app.candidateId);
    commit();
    revalidatePath("/candidate/messages");
    redirect(`/employer/candidates/${app.id}/chat`);
  }

  // Supabase: load application via RLS-scoped client.
  const { userClient } = await import("@/server/supabase/clients");
  const sb = await userClient();
  const { data: app } = await sb
    .from("applications")
    .select("id, job_id, org_id, candidate_id")
    .eq("id", applicationId)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  if (!app) notFound();
  const { data: job } = await sb.from("jobs").select("id, org_id, location").eq("id", app.job_id).maybeSingle();
  assertJobAccess(
    ctx,
    job
      ? {
          id: String(job.id),
          orgId: String(job.org_id),
          location: job.location as import("@/lib/domain/types").Job["location"],
        }
      : undefined,
  );
  await ensureConversation(ctx.org.id, String(app.candidate_id));
  revalidatePath("/candidate/messages");
  redirect(`/employer/candidates/${app.id}/chat`);
}

/** Creates the hiring thread if needed, then returns it so the messaging dock can open with a draft. */
export async function prepareApplicantChat(applicationId: string): Promise<ActionResult<{ conversationId: string; draft: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("applications:view");
    let candidateId = "";
    let candidateName = "";

    if (dataMode() === "demo") {
      const state = db();
      const app = state.applications.find((a) => a.id === applicationId && a.orgId === ctx.org.id);
      if (!app) throw new UserFacingError("That application could not be found.");
      assertJobAccess(
        ctx,
        state.jobs.find((j) => j.id === app.jobId),
      );
      const candidate = state.candidates.find((c) => c.id === app.candidateId);
      if (!candidate) throw new UserFacingError("That applicant could not be found.");
      candidateId = candidate.id;
      candidateName = candidate.preferredName || candidate.fullName.split(" ")[0] || candidate.fullName;
    } else {
      const { userClient } = await import("@/server/supabase/clients");
      const sb = await userClient();
      const { data: app } = await sb
        .from("applications")
        .select("id, job_id, org_id, candidate_id")
        .eq("id", applicationId)
        .eq("org_id", ctx.org.id)
        .maybeSingle();
      if (!app) throw new UserFacingError("That application could not be found.");
      const { data: job } = await sb.from("jobs").select("id, org_id, location").eq("id", app.job_id).maybeSingle();
      assertJobAccess(
        ctx,
        job
          ? {
              id: String(job.id),
              orgId: String(job.org_id),
              location: job.location as import("@/lib/domain/types").Job["location"],
            }
          : undefined,
      );
      candidateId = String(app.candidate_id);
      const chatCtx = await loadHiringChatContext(ctx.org.id, candidateId);
      if (!chatCtx) throw new UserFacingError("That applicant could not be found.");
      candidateName = chatCtx.candidate.preferredName || chatCtx.candidate.fullName.split(" ")[0] || chatCtx.candidate.fullName;
    }

    const conversation = await ensureConversation(ctx.org.id, candidateId);
    demoSideEffect(() => commit());
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    revalidatePath("/employer", "layout");
    return { conversationId: conversation.id, draft: `Hi ${candidateName},` };
  });
}

type ChatAccess = {
  conv: Conversation;
  sessionUserId: string;
  senderName: string;
  fromCandidate: boolean;
  appId: string;
  candidateName: string;
  candidateUserId?: string;
  orgName: string;
  orgMemberUserIds: string[];
};

async function authorizeChat(conversationId: string): Promise<ChatAccess> {
  const session = await getSessionUser();
  if (!session) throw new UserFacingError(MESSAGING_DENIAL.sessionExpired);
  const conv = await getConversation(conversationId);
  if (!conv) throw new UserFacingError(MESSAGING_DENIAL.notFound);
  const ctx = await loadHiringChatContext(conv.orgId, conv.candidateId);
  if (!ctx) throw new UserFacingError(MESSAGING_DENIAL.revokedAccess);

  const fromCandidate = session.user.candidateId === ctx.candidate.id;
  if (!fromCandidate) {
    const employer = await getEmployerContext();
    const allowed =
      employer &&
      employer.user.id === session.user.id &&
      employer.org.id === conv.orgId &&
      employer.can("applications:view") &&
      canSeeJob(employer, ctx.job ?? undefined);
    if (!allowed) throw new UserFacingError(MESSAGING_DENIAL.revokedAccess);
  } else if (ctx.candidate.userId && ctx.candidate.userId !== session.user.id) {
    throw new UserFacingError(MESSAGING_DENIAL.revokedAccess);
  }

  return {
    conv,
    sessionUserId: session.user.id,
    senderName: session.user.name,
    fromCandidate,
    appId: ctx.application.id,
    candidateName: ctx.candidate.preferredName || ctx.candidate.fullName,
    candidateUserId: ctx.candidate.userId,
    orgName: ctx.org.name,
    orgMemberUserIds: ctx.orgMemberUserIds,
  };
}

function refreshChat(appId: string) {
  revalidatePath("/candidate", "layout");
  revalidatePath("/employer", "layout");
  revalidatePath(`/employer/candidates/${appId}/chat`);
}

function asMutable(message: ChatMessage): MutableMessage {
  return message;
}

async function postChatMessage(
  conversationId: string,
  body: string,
  replyToId: string | undefined,
  files: File[],
  clientId = "",
): Promise<ActionResult> {
  return run(async () => {
    const text = body.trim();
    if (!text && files.length === 0) throw new UserFacingError("Write a message first.");
    if (text.length > MAX_MESSAGE_CHARS) throw new UserFacingError("Messages can be up to 2,000 characters.");
    if (files.length > MAX_CHAT_FILES) throw new UserFacingError("You can attach up to 4 files.");
    const access = await authorizeChat(conversationId);
    if (replyToId && !access.conv.messages.some((m) => m.id === replyToId)) {
      throw new UserFacingError("That message is no longer in this chat.");
    }

    const folderId = chatAttachmentFolderId(access.conv.orgId, access.conv.id);
    const stored: ChatAttachment[] = [];
    try {
      for (const file of files) {
        const saved = await storeAuthorizedChatUpload(file, folderId);
        stored.push({ id: newId("att"), ...saved });
      }
    } catch (err) {
      for (const item of stored) await deleteChatAttachment(item.storageKey);
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }

    const now = new Date().toISOString();
    const message: ChatMessage = {
      id: newId("msg"),
      senderUserId: access.sessionUserId,
      body: text,
      at: now,
      replyToId,
      clientId: clientId || undefined,
      attachments: stored.length ? stored : undefined,
    };

    const repo = getMessagingRepo();
    const result = await repo.appendHiringMessage(conversationId, message);
    if (!result.created) {
      for (const item of stored) await deleteChatAttachment(item.storageKey);
      return undefined;
    }

    const readPatch = access.fromCandidate
      ? { candidateLastReadAt: now, updatedAt: now }
      : { employerLastReadAt: now, updatedAt: now };
    await repo.updateHiringConversationMeta({
      id: access.conv.id,
      candidateStarred: access.conv.candidateStarred,
      employerStarred: access.conv.employerStarred,
      candidateLastReadAt: access.fromCandidate ? now : access.conv.candidateLastReadAt,
      employerLastReadAt: access.fromCandidate ? access.conv.employerLastReadAt : now,
      ...readPatch,
    });

    const previewSource = text || messagePreview({ body: "", attachments: stored });
    const preview = previewSource.length > 140 ? `${previewSource.slice(0, 137)}…` : previewSource;
    if (access.fromCandidate) {
      for (const memberUserId of access.orgMemberUserIds) {
        if (memberUserId === access.sessionUserId) continue;
        await emitNotification({
          orgId: access.conv.orgId,
          userId: memberUserId,
          kind: "message",
          title: `${access.candidateName} sent a message`,
          body: preview,
          href: `/employer/candidates/${access.appId}/chat`,
          idempotencyKey: `hire-msg:${message.id}:u:${memberUserId}`,
          channels: ["in_app"],
        });
      }
    } else if (access.candidateUserId && access.candidateUserId !== access.sessionUserId) {
      await emitNotification({
        orgId: access.conv.orgId,
        userId: access.candidateUserId,
        kind: "message",
        section: "job_search",
        title: `${access.senderName} from ${access.orgName} messaged you`,
        body: preview,
        href: `/candidate/messages/${access.conv.id}`,
        idempotencyKey: `hire-msg:${message.id}:u:${access.candidateUserId}`,
        channels: ["in_app"],
      });
    }
    await recordAuditEvent({
      orgId: access.conv.orgId,
      actorId: access.sessionUserId,
      action: "message.sent",
      targetType: "conversation",
      targetId: access.conv.id,
      detail: stored.length ? `attachments=${stored.length}` : undefined,
    });

    refreshChat(access.appId);
    return undefined;
  });
}

export async function sendChatMessage(conversationIdOrForm: string | FormData, body?: string): Promise<ActionResult> {
  if (typeof conversationIdOrForm !== "string") {
    const form = conversationIdOrForm;
    const files = form.getAll("file").filter((file): file is File => file instanceof File && file.size > 0);
    const reply = String(form.get("replyToId") ?? "");
    const clientId = String(form.get("clientId") ?? "");
    return postChatMessage(String(form.get("conversationId") ?? ""), String(form.get("body") ?? ""), reply || undefined, files, clientId);
  }
  return postChatMessage(conversationIdOrForm, body ?? "", undefined, []);
}

function changeMessage(
  conversationId: string,
  messageId: string,
  change: (message: MutableMessage, userId: string, now: string) => void,
): Promise<ActionResult> {
  return run(async () => {
    const access = await authorizeChat(conversationId);
    const message = access.conv.messages.find((m) => m.id === messageId);
    if (!message) throw new UserFacingError("That message is no longer in this chat.");
    const now = new Date().toISOString();
    const draft = { ...message, reactions: message.reactions ? [...message.reactions] : undefined, attachments: message.attachments ? [...message.attachments] : undefined };
    try {
      change(asMutable(draft), access.sessionUserId, now);
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "That message couldn't be updated.");
    }
    await getMessagingRepo().updateHiringMessage(conversationId, draft);
    refreshChat(access.appId);
    return undefined;
  });
}

export async function editChatMessage(conversationId: string, messageId: string, body: string): Promise<ActionResult> {
  return changeMessage(conversationId, messageId, (message, userId, now) => applyEdit(message, userId, body, now));
}

export async function unsendChatMessage(conversationId: string, messageId: string): Promise<ActionResult> {
  return run(async () => {
    const access = await authorizeChat(conversationId);
    const message = access.conv.messages.find((m) => m.id === messageId);
    if (!message) throw new UserFacingError("That message is no longer in this chat.");
    const now = new Date().toISOString();
    const draft = { ...message, reactions: message.reactions ? [...message.reactions] : undefined, attachments: message.attachments ? [...message.attachments] : undefined };
    let removed: ChatAttachment[] = [];
    try {
      removed = applyUnsend(asMutable(draft), access.sessionUserId, now);
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "That message couldn't be unsent.");
    }
    await getMessagingRepo().updateHiringMessage(conversationId, draft);
    for (const item of removed) await deleteChatAttachment(item.storageKey);
    refreshChat(access.appId);
    return undefined;
  });
}

export async function togglePinChatMessage(conversationId: string, messageId: string): Promise<ActionResult> {
  return changeMessage(conversationId, messageId, (message) => {
    applyPin(message);
  });
}

export async function toggleChatReaction(conversationId: string, messageId: string, emoji: string): Promise<ActionResult> {
  return changeMessage(conversationId, messageId, (message, userId) => applyReaction(message, userId, emoji));
}

export async function forwardChatMessage(conversationId: string, messageId: string, targetConversationId: string): Promise<ActionResult> {
  return run(async () => {
    const access = await authorizeChat(conversationId);
    const source = access.conv.messages.find((m) => m.id === messageId);
    if (!source || source.unsentAt) throw new UserFacingError("That message can't be forwarded.");
    const target = await authorizeChat(targetConversationId);
    if (target.conv.id === access.conv.id) throw new UserFacingError("Choose a different chat.");
    const copies: ChatAttachment[] = [];
    const targetFolder = chatAttachmentFolderId(target.conv.orgId, target.conv.id);
    for (const item of source.attachments ?? []) {
      const copied = await copyAuthorizedChatFile(item.storageKey, targetFolder);
      if (copied) copies.push({ ...item, id: newId("att"), storageKey: copied.storageKey });
    }
    const now = new Date().toISOString();
    const forwarded: ChatMessage = {
      id: newId("msg"),
      senderUserId: access.sessionUserId,
      body: source.body,
      at: now,
      forwarded: true,
      attachments: copies.length ? copies : undefined,
    };
    await getMessagingRepo().appendHiringMessage(target.conv.id, forwarded);
    await getMessagingRepo().updateHiringConversationMeta({
      id: target.conv.id,
      candidateStarred: target.conv.candidateStarred,
      employerStarred: target.conv.employerStarred,
      candidateLastReadAt: target.fromCandidate ? now : target.conv.candidateLastReadAt,
      employerLastReadAt: target.fromCandidate ? target.conv.employerLastReadAt : now,
      updatedAt: now,
    });
    refreshChat(access.appId);
    refreshChat(target.appId);
    return undefined;
  });
}

export async function markConversationRead(conversationId: string): Promise<ActionResult> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError(MESSAGING_DENIAL.sessionExpired);
    const conv = await getConversation(conversationId);
    if (!conv) throw new UserFacingError(MESSAGING_DENIAL.notFound);

    const now = new Date().toISOString();
    const fromCandidate = session.user.candidateId === conv.candidateId;

    if (fromCandidate) {
      const ctx = await loadHiringChatContext(conv.orgId, conv.candidateId);
      if (!ctx || ctx.candidate.userId !== session.user.id) throw new UserFacingError(MESSAGING_DENIAL.revokedAccess);
      await getMessagingRepo().updateHiringConversationMeta({
        id: conv.id,
        candidateStarred: conv.candidateStarred,
        employerStarred: conv.employerStarred,
        candidateLastReadAt: now,
        employerLastReadAt: conv.employerLastReadAt,
        updatedAt: conv.updatedAt,
      });
      await markMessageNotificationsRead(conversationId);
    } else {
      const employer = await getEmployerContext();
      if (!employer || employer.org.id !== conv.orgId) throw new UserFacingError(MESSAGING_DENIAL.revokedAccess);
      await getMessagingRepo().updateHiringConversationMeta({
        id: conv.id,
        candidateStarred: conv.candidateStarred,
        employerStarred: conv.employerStarred,
        candidateLastReadAt: conv.candidateLastReadAt,
        employerLastReadAt: now,
        updatedAt: conv.updatedAt,
      });
      const app = await loadLatestApplication(conv.orgId, conv.candidateId);
      await markMessageNotificationsRead(app?.id ?? conversationId);
    }

    return undefined;
  });
}

/** Marks a hiring chat unread for the current employer (resets last-read). */
export async function markConversationUnread(conversationId: string): Promise<ActionResult> {
  return run(async () => {
    const employer = await getEmployerContext();
    if (!employer || !employer.can("applications:view")) throw new UserFacingError("You can't update this chat.");
    const conv = await getConversation(conversationId);
    if (!conv || conv.orgId !== employer.org.id) throw new UserFacingError("This chat could not be found.");
    await getMessagingRepo().updateHiringConversationMeta({
      id: conv.id,
      candidateStarred: conv.candidateStarred,
      employerStarred: conv.employerStarred,
      candidateLastReadAt: conv.candidateLastReadAt,
      employerLastReadAt: undefined,
      updatedAt: conv.updatedAt,
    });
    revalidatePath("/employer/messages");
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

export async function toggleConversationStarred(conversationId: string): Promise<ActionResult<{ starred: boolean }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError(MESSAGING_DENIAL.sessionExpired);
    const conv = await getConversation(conversationId);
    if (!conv) throw new UserFacingError(MESSAGING_DENIAL.notFound);
    const repo = getMessagingRepo();

    if (session.user.candidateId === conv.candidateId) {
      const starred = !conv.candidateStarred;
      await repo.updateHiringConversationMeta({
        id: conv.id,
        candidateStarred: starred,
        employerStarred: conv.employerStarred,
        candidateLastReadAt: conv.candidateLastReadAt,
        employerLastReadAt: conv.employerLastReadAt,
        updatedAt: conv.updatedAt,
      });
      revalidatePath("/candidate/messages");
      revalidatePath("/candidate", "layout");
      return { starred };
    }

    const employer = await getEmployerContext();
    if (!employer || employer.org.id !== conv.orgId || !employer.can("applications:view")) {
      throw new UserFacingError(MESSAGING_DENIAL.revokedAccess);
    }
    const starred = !conv.employerStarred;
    await repo.updateHiringConversationMeta({
      id: conv.id,
      candidateStarred: conv.candidateStarred,
      employerStarred: starred,
      candidateLastReadAt: conv.candidateLastReadAt,
      employerLastReadAt: conv.employerLastReadAt,
      updatedAt: conv.updatedAt,
    });
    revalidatePath("/employer/messages");
    revalidatePath("/employer", "layout");
    return { starred };
  });
}

/** @deprecated Prefer listConversations from services/chat — kept for any sync demo callers. */
export async function listHiringConversationsForPage(opts?: { orgId?: string; candidateId?: string }) {
  return listConversations(opts);
}
