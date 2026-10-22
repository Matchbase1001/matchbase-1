import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChatRoom } from "@/components/chat/chat-room";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { relativeTime } from "@/lib/utils";
import { markConversationRead } from "@/server/actions/chat";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { conversationBetween } from "@/server/services/chat";
import { userName } from "@/server/queries/employer";

export const metadata: Metadata = { title: "Chat" };

export default async function EmployerChatPage({ params }: PageProps<"/employer/candidates/[id]/chat">) {
  const { id } = await params;
  const ctx = await requireEmployer("applications:view");
  const state = db();
  const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
  if (!app) notFound();
  assertJobAccess(
    ctx,
    state.jobs.find((j) => j.id === app.jobId),
  );
  const candidate = state.candidates.find((c) => c.id === app.candidateId);
  if (!candidate) notFound();
  const conversation = conversationBetween(ctx.org.id, candidate.id);
  if (!conversation) notFound();
  const orgMemberIds = new Set(state.members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
  await markConversationRead(conversation.id);
  const orgName = ctx.org.name;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href="/employer/messages" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> All messages
        </Link>
        <Link href={`/employer/candidates/${app.id}`} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
          Back to {candidate.fullName}
        </Link>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{candidate.fullName}</CardTitle>
          <CardDescription>Chat with {candidate.preferredName || candidate.fullName}. This room is only for your organisation and this candidate.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChatRoom
            conversationId={conversation.id}
            messages={conversation.messages.map((m) => {
              // Sides are party-based: anyone on the employer team sits on the
              // right, the candidate on the left — regardless of which team
              // member is viewing, and even when a candidate record has no
              // linked user id.
              const fromCandidate = !orgMemberIds.has(m.senderUserId);
              return {
                id: m.id,
                body: m.body,
                at: relativeTime(m.at),
                side: fromCandidate ? ("left" as const) : ("right" as const),
                own: m.senderUserId === ctx.user.id,
                senderName: fromCandidate ? candidate.fullName : `${userName(m.senderUserId)} · ${orgName}`,
                avatarUrl: fromCandidate && candidate.photo ? `/employer/candidates/${app.id}/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined,
              };
            })}
          />
        </CardContent>
      </Card>
    </div>
  );
}
