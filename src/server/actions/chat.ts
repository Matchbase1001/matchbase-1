"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { assertJobAccess, getEmployerContext, getSessionUser, requireEmployer } from "@/server/auth/session";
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
        job &&
        (employer.member.role !== "hiring_manager" || employer.member.assignedJobIds.includes(job.id));
      if (!allowed) throw new UserFacingError("You can't send messages in this chat.");
    }

    const now = new Date().toISOString();
    conv.messages.push({ id: newId("msg"), senderUserId: session.user.id, body: parsed.data, at: now });
    conv.updatedAt = now;

    const preview = parsed.data.length > 140 ? `${parsed.data.slice(0, 137)}…` : parsed.data;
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
        title: `${org.name} sent a message`,
        body: preview,
        href: `/candidate/messages/${conv.id}`,
      });
    }

    commit();
    revalidatePath("/candidate/messages", "layout");
    revalidatePath(`/employer/candidates/${app.id}/chat`);
    return undefined;
  });
}
