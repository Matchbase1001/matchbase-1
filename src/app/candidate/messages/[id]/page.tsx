import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChatRoom } from "@/components/chat/chat-room";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildThreadMessage } from "@/lib/chat/message";
import { markConversationRead } from "@/server/actions/chat";
import { requireCandidate } from "@/server/auth/session";
import { listConversations } from "@/server/services/chat";
import { loadHiringChatContext, loadOrgName } from "@/server/queries/messaging-auth";

export const metadata: Metadata = { title: "Chat" };

export default async function CandidateChatPage({ params }: PageProps<"/candidate/messages/[id]">) {
  const { id } = await params;
  const { user, candidate } = await requireCandidate();
  const allChats = await listConversations({ candidateId: candidate.id });
  const conversation = allChats.find((c) => c.id === id);
  if (!conversation) notFound();
  await markConversationRead(conversation.id);

  const chatCtx = await loadHiringChatContext(conversation.orgId, conversation.candidateId);
  const orgName = chatCtx?.org.name ?? (await loadOrgName(conversation.orgId));
  const jobTitle = chatCtx?.job?.title;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/candidate/messages?view=hiring" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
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
            forwardTargets={await Promise.all(
              allChats
                .filter((c) => c.id !== conversation.id)
                .map(async (c) => ({ id: c.id, label: await loadOrgName(c.orgId) })),
            )}
            messages={conversation.messages.map((m) => {
              const mine = m.senderUserId === user.id;
              const nameOf = (senderId: string) => (senderId === user.id ? candidate.fullName : `Teammate · ${orgName}`);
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
