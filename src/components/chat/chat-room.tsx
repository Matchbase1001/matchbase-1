"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { editChatMessage, forwardChatMessage, sendChatMessage, toggleChatReaction, togglePinChatMessage, unsendChatMessage } from "@/server/actions/chat";
import type { ReactionEmoji, ThreadMessage } from "@/lib/chat/message";
import { MessageThread } from "@/components/chat/message-thread";

type Act = { ok: true } | { ok: false; error: string };

const POLL_MS = 20_000;

/** Hiring chat between a candidate and an employer organisation. Polls while mounted; no typing/presence. */
export function ChatRoom({
  conversationId,
  messages,
  forwardTargets,
  fill,
}: {
  conversationId: string;
  messages: ThreadMessage[];
  forwardTargets: { id: string; label: string }[];
  fill?: boolean;
}) {
  const router = useRouter();
  const finish = async (res: { ok: true; data?: unknown; message?: string } | { ok: false; error: string }): Promise<Act> => {
    if (res.ok) router.refresh();
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [conversationId, router]);

  return (
    <MessageThread
      conversationId={conversationId}
      messages={messages}
      forwardTargets={forwardTargets}
      fill={fill}
      onSend={async ({ body, replyToId, files, clientId }) => {
        const form = new FormData();
        form.set("conversationId", conversationId);
        form.set("body", body);
        form.set("clientId", clientId);
        if (replyToId) form.set("replyToId", replyToId);
        for (const file of files) form.append("file", file);
        return finish(await sendChatMessage(form));
      }}
      onEdit={async (messageId, body) => finish(await editChatMessage(conversationId, messageId, body))}
      onUnsend={async (messageId) => finish(await unsendChatMessage(conversationId, messageId))}
      onPin={async (messageId) => finish(await togglePinChatMessage(conversationId, messageId))}
      onReact={async (messageId, emoji: ReactionEmoji) => finish(await toggleChatReaction(conversationId, messageId, emoji))}
      onForward={async (messageId, targetId) => finish(await forwardChatMessage(conversationId, messageId, targetId))}
    />
  );
}
