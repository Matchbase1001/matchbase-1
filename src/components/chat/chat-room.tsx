"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { sendChatMessage } from "@/server/actions/chat";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { Textarea } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

export interface ChatLine {
  id: string;
  body: string;
  at: string;
  /**
   * Which side of the log the message sits on: the viewer's own party
   * (employer team, or the candidate when they are viewing) on the right,
   * the other party on the left.
   */
  side: "left" | "right";
  /** True only when the signed-in viewer personally sent it (labelled "You"). */
  own: boolean;
  senderName: string;
  /** Real profile photo where one exists (e.g. the candidate); initials avatar otherwise. */
  avatarUrl?: string;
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
        {messages.map((m) => {
          const right = m.side === "right";
          return (
            <li key={m.id} className={cn("flex max-w-[85%] items-start gap-2", right ? "ml-auto flex-row-reverse" : "mr-auto")}>
              <Avatar name={m.senderName} src={m.avatarUrl} tone={right ? "primary" : "neutral"} className="mt-0.5 size-8 ring-1 ring-border" />
              <div className={cn("min-w-0", right && "flex flex-col items-end")}>
                <p className={cn("mb-1 flex items-baseline gap-2 text-xs", right && "flex-row-reverse")}>
                  <span className="font-medium text-foreground">{m.own ? "You" : m.senderName}</span>
                  <span className="text-muted-foreground">{m.at}</span>
                </p>
                <div className={right ? "rounded-2xl rounded-tr-md bg-primary px-4 py-2 text-primary-foreground" : "rounded-2xl rounded-tl-md bg-surface-subtle px-4 py-2"}>
                  <p className="whitespace-pre-line text-sm">{m.body}</p>
                </div>
              </div>
            </li>
          );
        })}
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
