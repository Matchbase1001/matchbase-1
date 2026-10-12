import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChatRoom } from "@/components/chat/chat-room";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { relativeTime } from "@/lib/utils";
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
  const org = db().organisations.find((o) => o.id === conversation.orgId);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/candidate/messages" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All messages
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>{org?.name ?? "Employer"}</CardTitle>
          <CardDescription>Chat with this employer. Only the two of you can see it.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChatRoom
            conversationId={conversation.id}
            messages={conversation.messages.map((m) => ({
              id: m.id,
              body: m.body,
              at: relativeTime(m.at),
              mine: m.senderUserId === user.id,
              senderName: m.senderUserId === user.id ? candidate.fullName : userName(m.senderUserId),
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
