import type { ThreadMessage } from "@/lib/chat/message";

export type DockSide = "hiring" | "workplace";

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
