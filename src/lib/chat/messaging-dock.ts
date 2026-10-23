export type DockSide = "hiring" | "workplace";

export interface DockMessage {
  id: string;
  body: string;
  at: string;
  mine: boolean;
  senderName: string;
  avatarUrl?: string;
}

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
  messages: DockMessage[];
}
