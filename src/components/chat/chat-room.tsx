"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { sendChatMessage } from "@/server/actions/chat";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";

export interface ChatLine {
  id: string;
  body: string;
  at: string;
  mine: boolean;
  senderName: string;
}

export function ChatRoom({ conversationId, messages }: { conversationId: string; messages: ChatLine[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, start] = useTransition();

  const send = () => {
    const body = text;
    start(async () => {
      const res = await sendChatMessage(conversationId, body);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setText("");
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex min-h-72 flex-col gap-3" aria-label="Messages">
        {messages.length === 0 ? <li className="rounded-lg bg-surface-subtle px-4 py-8 text-center text-sm text-muted-foreground">No messages yet. Say hello.</li> : null}
        {messages.map((m) => (
          <li key={m.id} className={m.mine ? "ml-auto max-w-[80%]" : "mr-auto max-w-[80%]"}>
            <div className={m.mine ? "rounded-2xl rounded-br-md bg-primary px-4 py-2 text-primary-foreground" : "rounded-2xl rounded-bl-md bg-surface-subtle px-4 py-2"}>
              <p className="text-xs font-medium opacity-80">{m.senderName}</p>
              <p className="whitespace-pre-line text-sm">{m.body}</p>
            </div>
            <p className={m.mine ? "mt-1 text-right text-xs text-muted-foreground" : "mt-1 text-xs text-muted-foreground"}>{m.at}</p>
          </li>
        ))}
      </ol>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send();
        }}
      >
        <label htmlFor="chat-body" className="sr-only">
          Message
        </label>
        <Textarea id="chat-body" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" className="min-h-11 flex-1" />
        <Button type="submit" disabled={pending || !text.trim()}>
          <Send /> {pending ? "Sending…" : "Send"}
        </Button>
      </form>
    </div>
  );
}
