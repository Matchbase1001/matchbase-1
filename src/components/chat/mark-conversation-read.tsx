"use client";

import { useEffect } from "react";
import { markConversationRead } from "@/server/actions/chat";

/** Marks the open hiring chat read after the page has rendered. */
export function MarkConversationRead({ conversationId }: { conversationId: string }) {
  useEffect(() => {
    void markConversationRead(conversationId);
  }, [conversationId]);
  return null;
}
