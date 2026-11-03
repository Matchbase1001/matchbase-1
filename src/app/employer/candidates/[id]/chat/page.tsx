import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChatRoom } from "@/components/chat/chat-room";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildThreadMessage } from "@/lib/chat/message";
import { markConversationRead } from "@/server/actions/chat";
import { assertJobAccess, canSeeJob, requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { conversationBetween, listConversations } from "@/server/services/chat";
import { loadHiringChatContext } from "@/server/queries/messaging-auth";
import { userClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Chat" };

export default async function EmployerChatPage({ params }: PageProps<"/employer/candidates/[id]/chat">) {
  const { id } = await params;
  const ctx = await requireEmployer("applications:view");

  let applicationId = id;
  let candidateId: string;
  let candidateName: string;
  let candidatePreferred: string;
  let candidatePhotoUploadedAt: string | undefined;
  let orgMemberIds: Set<string>;

  if (dataMode() === "demo") {
    const state = db();
    const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
    if (!app) notFound();
    assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === app.jobId),
    );
    const candidate = state.candidates.find((c) => c.id === app.candidateId);
    if (!candidate) notFound();
    candidateId = candidate.id;
    candidateName = candidate.fullName;
    candidatePreferred = candidate.preferredName || candidate.fullName;
    candidatePhotoUploadedAt = candidate.photo?.uploadedAt;
    orgMemberIds = new Set(state.members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
  } else {
    const sb = await userClient();
    const { data: app } = await sb
      .from("applications")
      .select("id, job_id, org_id, candidate_id")
      .eq("id", id)
      .eq("org_id", ctx.org.id)
      .maybeSingle();
    if (!app) notFound();
    applicationId = String(app.id);
    candidateId = String(app.candidate_id);
    const chatCtx = await loadHiringChatContext(ctx.org.id, candidateId);
    if (!chatCtx) notFound();
    assertJobAccess(ctx, chatCtx.job ?? undefined);
    candidateName = chatCtx.candidate.fullName;
    candidatePreferred = chatCtx.candidate.preferredName || chatCtx.candidate.fullName;
    candidatePhotoUploadedAt = chatCtx.candidate.photo?.uploadedAt;
    orgMemberIds = new Set(chatCtx.orgMemberUserIds);
  }

  const conversation = await conversationBetween(ctx.org.id, candidateId);
  if (!conversation) notFound();
  await markConversationRead(conversation.id);
  const orgName = ctx.org.name;
  const orgChats = await listConversations({ orgId: ctx.org.id });

  const forwardTargets: { id: string; label: string }[] = [];
  for (const c of orgChats) {
    if (c.id === conversation.id) continue;
    const other = await loadHiringChatContext(c.orgId, c.candidateId);
    if (!other || !canSeeJob(ctx, other.job ?? undefined)) continue;
    forwardTargets.push({ id: c.id, label: other.candidate.fullName });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href="/employer/messages" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> All messages
        </Link>
        <Link href={`/employer/candidates/${applicationId}`} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
          Back to {candidateName}
        </Link>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{candidateName}</CardTitle>
          <CardDescription>
            Chat with {candidatePreferred}. This room is only for your organisation and this candidate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChatRoom
            conversationId={conversation.id}
            forwardTargets={forwardTargets}
            messages={conversation.messages.map((m) => {
              const fromCandidate = !orgMemberIds.has(m.senderUserId);
              const nameOf = (senderId: string) =>
                orgMemberIds.has(senderId) ? `Teammate · ${orgName}` : candidateName;
              return buildThreadMessage({
                message: m,
                all: conversation.messages,
                viewerId: ctx.user.id,
                side: fromCandidate ? "left" : "right",
                senderName: nameOf(m.senderUserId),
                nameOf,
                avatarUrl:
                  fromCandidate && candidatePhotoUploadedAt
                    ? `/employer/candidates/${applicationId}/photo?v=${encodeURIComponent(candidatePhotoUploadedAt)}`
                    : undefined,
                conversationId: conversation.id,
                peerReadAt: conversation.candidateLastReadAt,
              });
            })}
          />
        </CardContent>
      </Card>
    </div>
  );
}
