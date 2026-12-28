import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

export interface ChatRoom {
  conversationId: string;
  orgId: string;
  kind: "direct" | "workplace" | "group";
  title: string;
  lastMessage: { body: string; at: string; senderName: string } | null;
  unread: number;
  updatedAt: string;
}
export interface Announcement {
  conversationId: string;
  messageId: string;
  room: string;
  body: string;
  at: string;
  by: string;
}
export interface ChatPerson {
  orgId: string;
  userId: string;
  name: string;
  role: string;
}
export interface ChatThread {
  conversationId: string;
  title: string;
  kind: string;
  /** Direct chats: the other person, and whether I blocked them. */
  otherUserId?: string;
  blocked?: boolean;
  hasEarlier: boolean;
  messages: { id: string; senderUserId?: string; body: string; at: string; mine: boolean; senderName: string; pinned: boolean; announcement: boolean; attachments: { fileName: string; kind: string }[] }[];
}

export const CHAT_KEY = ["teams", "chat"] as const;

export function useChats() {
  return useQuery({ queryKey: CHAT_KEY, queryFn: () => api.get<{ rooms: ChatRoom[]; announcements: Announcement[]; people: ChatPerson[] }>("/teams/chat"), refetchInterval: 30_000 });
}

export function useChatThread(id: string | undefined) {
  return useQuery({ queryKey: [...CHAT_KEY, id], enabled: !!id, queryFn: () => api.get<ChatThread>(`/teams/chat/${id}`), refetchInterval: 8_000 });
}

export const whenLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
};
