"use client";

import { useRouter } from "next/navigation";
import { editChatMessage, forwardChatMessage, sendChatMessage, toggleChatReaction, togglePinChatMessage, unsendChatMessage } from "@/server/actions/chat";
import type { ReactionEmoji, ThreadMessage } from "@/lib/chat/message";
import { MessageThread } from "@/components/chat/message-thread";

type Act = { ok: true } | { ok: false; error: string };

/** Hiring chat between a candidate and an employer organisation. */
export function ChatRoom({
  conversationId,
  messages,
  forwardTargets,
}: {
  conversationId: string;
  messages: ThreadMessage[];
  forwardTargets: { id: string; label: string }[];
}) {
  const router = useRouter();
  const finish = async (res: { ok: true; data?: unknown; message?: string } | { ok: false; error: string }): Promise<Act> => {
    if (res.ok) router.refresh();
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  return (
    <MessageThread
      messages={messages}
      forwardTargets={forwardTargets}
      onSend={async ({ body, replyToId, files }) => {
        const form = new FormData();
        form.set("conversationId", conversationId);
        form.set("body", body);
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
