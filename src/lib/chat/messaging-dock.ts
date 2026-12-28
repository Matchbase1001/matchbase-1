import type { ThreadMessage } from "@/lib/chat/message";

export type DockSide = "hiring" | "workplace";

/** Fired by Message applicant so the floating dock opens that hiring thread. */
export const OPEN_HIRING_CHAT_EVENT = "mb-open-hiring-chat";

export type OpenHiringChatDetail = {
  conversationId: string;
  draft?: string;
};

export interface DockConversation {
  id: string;
  side: DockSide;
  title: string;
  subtitle: string;
  avatarUrl?: string;
  unread: boolean;
  starred: boolean;
  href: string;
  preview: string;
  updatedAt: string;
  messages: ThreadMessage[];
}
