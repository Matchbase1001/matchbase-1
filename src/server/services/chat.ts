import "server-only";
import type { Conversation } from "@/lib/domain/types";
import { getMessagingRepo } from "@/server/db";

export async function listConversations(opts?: {
  orgId?: string;
  candidateId?: string;
}): Promise<Conversation[]> {
  return getMessagingRepo().listHiringConversations(opts);
}

export async function conversationBetween(orgId: string, candidateId: string): Promise<Conversation | undefined> {
  const list = await listConversations({ orgId, candidateId });
  return list[0];
}

export async function ensureConversation(orgId: string, candidateId: string): Promise<Conversation> {
  return getMessagingRepo().ensureHiringConversation(orgId, candidateId);
}

export async function getConversation(id: string): Promise<Conversation | null> {
  return getMessagingRepo().getHiringConversation(id);
}
