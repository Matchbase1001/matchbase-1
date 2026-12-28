import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChatRoom } from "@/components/chat/chat-room";
import { MarkConversationRead } from "@/components/chat/mark-conversation-read";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildThreadMessage } from "@/lib/chat/message";
import { requireCandidate } from "@/server/auth/session";
import { listConversations } from "@/server/services/chat";
import { loadHiringChatContext, loadOrgName, loadProfileNames } from "@/server/queries/messaging-auth";

export const metadata: Metadata = { title: "Chat" };

export default async function CandidateChatPage({ params }: PageProps<"/candidate/messages/[id]">) {
  const { id } = await params;
  const { user, candidate } = await requireCandidate();
  const allChats = await listConversations({ candidateId: candidate.id });
  const conversation = allChats.find((c) => c.id === id);
  if (!conversation) notFound();

  const chatCtx = await loadHiringChatContext(conversation.orgId, conversation.candidateId);
  const orgName = chatCtx?.org.name ?? (await loadOrgName(conversation.orgId));
  const jobTitle = chatCtx?.job?.title;
  const senderNames = await loadProfileNames(conversation.messages.map((m) => m.senderUserId));
  const nameOf = (senderId: string) => {
    if (senderId === user.id) return candidate.fullName;
    return senderNames.get(senderId) ?? orgName;
  };

  return (
    <div className="mx-auto flex h-[calc(100dvh-12.5rem)] max-w-3xl flex-col gap-3 md:h-[calc(100dvh-11rem)]">
      <Link href="/candidate/messages?view=hiring" className="inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All messages
      </Link>
      <MarkConversationRead conversationId={conversation.id} />
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardHeader className="shrink-0 border-b border-border pb-4">
          <CardTitle>{orgName}</CardTitle>
          <CardDescription>
            {jobTitle ? `About ${jobTitle}. ` : null}
            Only you and {orgName} can see this chat.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-h-0 flex-1 flex-col px-0 py-0">
          <ChatRoom
            fill
            conversationId={conversation.id}
            forwardTargets={await Promise.all(
              allChats
                .filter((c) => c.id !== conversation.id)
                .map(async (c) => ({ id: c.id, label: await loadOrgName(c.orgId) })),
            )}
            messages={conversation.messages.map((m) => {
              const mine = m.senderUserId === user.id;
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
