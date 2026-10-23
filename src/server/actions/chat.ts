"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { assertJobAccess, canSeeJob, getEmployerContext, getSessionUser, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { notify } from "@/server/services/audit";
import { ensureConversation, listConversations } from "@/server/services/chat";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

function latestApplication(orgId: string, candidateId: string) {
  return db()
    .applications.filter((a) => a.orgId === orgId && a.candidateId === candidateId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** Opens the chat room for this application, creating it the first time. */
export async function openEmployerChat(formData: FormData): Promise<void> {
  const applicationId = String(formData.get("applicationId") ?? "");
  const ctx = await requireEmployer("applications:view");
  const state = db();
  const app = state.applications.find((a) => a.id === applicationId && a.orgId === ctx.org.id);
  if (!app) notFound();
  assertJobAccess(
    ctx,
    state.jobs.find((j) => j.id === app.jobId),
  );
  ensureConversation(ctx.org.id, app.candidateId);
  commit();
  revalidatePath("/candidate/messages");
  redirect(`/employer/candidates/${app.id}/chat`);
}

const messageSchema = z.string().trim().min(1, "Write a message first.").max(2000, "Messages can be up to 2,000 characters.");

export async function sendChatMessage(conversationId: string, body: string): Promise<ActionResult> {
  return run(async () => {
    const parsed = messageSchema.safeParse(body);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Write a message first.");
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to send a message.");
    const conv = listConversations().find((c) => c.id === conversationId);
    if (!conv) throw new UserFacingError("This chat could not be found.");

    const state = db();
    const candidate = state.candidates.find((c) => c.id === conv.candidateId);
    const org = state.organisations.find((o) => o.id === conv.orgId);
    const app = latestApplication(conv.orgId, conv.candidateId);
    if (!candidate || !org || !app) throw new UserFacingError("This chat could not be found.");

    const fromCandidate = session.user.candidateId === candidate.id;
    if (!fromCandidate) {
      const employer = await getEmployerContext();
      const job = state.jobs.find((j) => j.id === app.jobId);
      const allowed =
        employer &&
        employer.user.id === session.user.id &&
        employer.org.id === conv.orgId &&
        employer.can("applications:view") &&
        canSeeJob(employer, job);
      if (!allowed) throw new UserFacingError("You can't send messages in this chat.");
    }

    const now = new Date().toISOString();
    conv.messages.push({ id: newId("msg"), senderUserId: session.user.id, body: parsed.data, at: now });
    conv.updatedAt = now;
    if (fromCandidate) conv.candidateLastReadAt = now;
    else conv.employerLastReadAt = now;

    const preview = parsed.data.length > 140 ? `${parsed.data.slice(0, 137)}…` : parsed.data;
    const senderName = session.user.name;
    if (fromCandidate) {
      for (const member of state.members.filter((m) => m.orgId === conv.orgId && m.userId !== session.user.id)) {
        notify({
          userId: member.userId,
          kind: "message",
          title: `${candidate.preferredName || candidate.fullName} sent a message`,
          body: preview,
          href: `/employer/candidates/${app.id}/chat`,
        });
      }
    } else if (candidate.userId && candidate.userId !== session.user.id) {
      notify({
        userId: candidate.userId,
        kind: "message",
        section: "job_search",
        title: `${senderName} from ${org.name} messaged you`,
        body: preview,
        href: `/candidate/messages/${conv.id}`,
      });
    }

    commit();
    revalidatePath("/candidate", "layout");
    revalidatePath("/employer", "layout");
    revalidatePath(`/employer/candidates/${app.id}/chat`);
    return undefined;
  });
}

export async function markConversationRead(conversationId: string): Promise<ActionResult> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to continue.");
    const conv = listConversations().find((c) => c.id === conversationId);
    if (!conv) throw new UserFacingError("This chat could not be found.");

    const state = db();
    const candidate = state.candidates.find((c) => c.id === conv.candidateId);
    const now = new Date().toISOString();
    const fromCandidate = session.user.candidateId === conv.candidateId;

    if (fromCandidate) {
      if (!candidate || candidate.userId !== session.user.id) throw new UserFacingError("You can't open this chat.");
      conv.candidateLastReadAt = now;
      for (const n of state.notifications) {
        if (n.userId === session.user.id && n.kind === "message" && !n.readAt && n.href?.includes(conversationId)) n.readAt = now;
      }
    } else {
      const employer = await getEmployerContext();
      if (!employer || employer.org.id !== conv.orgId) throw new UserFacingError("You can't open this chat.");
      conv.employerLastReadAt = now;
      const app = latestApplication(conv.orgId, conv.candidateId);
      for (const n of state.notifications) {
        if (n.userId === session.user.id && n.kind === "message" && !n.readAt && app && n.href?.includes(app.id)) n.readAt = now;
      }
    }

    commit();
    revalidatePath("/candidate", "layout");
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

/** Marks a hiring chat unread for the current employer (resets last-read). */
export async function markConversationUnread(conversationId: string): Promise<ActionResult> {
  return run(async () => {
    const employer = await getEmployerContext();
    if (!employer || !employer.can("applications:view")) throw new UserFacingError("You can't update this chat.");
    const conv = listConversations().find((c) => c.id === conversationId);
    if (!conv || conv.orgId !== employer.org.id) throw new UserFacingError("This chat could not be found.");
    conv.employerLastReadAt = undefined;
    commit();
    revalidatePath("/employer/messages");
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

export async function toggleConversationStarred(conversationId: string): Promise<ActionResult<{ starred: boolean }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to continue.");
    const conv = listConversations().find((c) => c.id === conversationId);
    if (!conv) throw new UserFacingError("This chat could not be found.");

    if (session.user.candidateId === conv.candidateId) {
      conv.candidateStarred = !conv.candidateStarred;
      commit();
      revalidatePath("/candidate/messages");
      revalidatePath("/candidate", "layout");
      return { starred: !!conv.candidateStarred };
    }

    const employer = await getEmployerContext();
    if (!employer || employer.org.id !== conv.orgId || !employer.can("applications:view")) {
      throw new UserFacingError("You can't update this chat.");
    }
    conv.employerStarred = !conv.employerStarred;
    commit();
    revalidatePath("/employer/messages");
    revalidatePath("/employer", "layout");
    return { starred: !!conv.employerStarred };
  });
}
