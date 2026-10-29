import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChatRoom } from "@/components/chat/chat-room";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildThreadMessage } from "@/lib/chat/message";
import { markConversationRead } from "@/server/actions/chat";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";
import { userName } from "@/server/queries/employer";

export const metadata: Metadata = { title: "Chat" };

export default async function CandidateChatPage({ params }: PageProps<"/candidate/messages/[id]">) {
  const { id } = await params;
  const { user, candidate } = await requireCandidate();
  const conversation = listConversations().find((c) => c.id === id && c.candidateId === candidate.id);
  if (!conversation) notFound();
  await markConversationRead(conversation.id);

  const state = db();
  const org = state.organisations.find((o) => o.id === conversation.orgId);
  const app = state.applications
    .filter((a) => a.orgId === conversation.orgId && a.candidateId === conversation.candidateId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const jobTitle = app ? state.jobs.find((j) => j.id === app.jobId)?.title : undefined;
  const orgName = org?.name ?? "Employer";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/candidate/messages" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All messages
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>{orgName}</CardTitle>
          <CardDescription>
            {jobTitle ? `About ${jobTitle}. ` : null}
            Only you and {orgName} can see this chat.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChatRoom
            conversationId={conversation.id}
            forwardTargets={listConversations()
              .filter((c) => c.candidateId === candidate.id && c.id !== conversation.id)
              .map((c) => ({ id: c.id, label: state.organisations.find((o) => o.id === c.orgId)?.name ?? "Chat" }))}
            messages={conversation.messages.map((m) => {
              const mine = m.senderUserId === user.id;
              const nameOf = (id: string) => (id === user.id ? candidate.fullName : `${userName(id)} · ${orgName}`);
              return buildThreadMessage({
                message: m,
                all: conversation.messages,
                viewerId: user.id,
                side: mine ? "right" : "left",
                senderName: nameOf(m.senderUserId),
                nameOf,
                avatarUrl: mine && candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined,
                conversationId: conversation.id,
                peerReadAt: conversation.employerLastReadAt,
              });
            })}
          />
        </CardContent>
      </Card>
    </div>
  );
}
