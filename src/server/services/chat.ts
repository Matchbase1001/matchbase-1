import "server-only";
import type { Conversation } from "@/lib/domain/types";
import { db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

export function listConversations(): Conversation[] {
  const state = db();
  state.conversations ??= [];
  return state.conversations;
}

export function conversationBetween(orgId: string, candidateId: string): Conversation | undefined {
  return listConversations().find((c) => c.orgId === orgId && c.candidateId === candidateId);
}

export function ensureConversation(orgId: string, candidateId: string): Conversation {
  const existing = conversationBetween(orgId, candidateId);
  if (existing) return existing;
  const now = new Date().toISOString();
  const created: Conversation = { id: newId("chat"), orgId, candidateId, messages: [], createdAt: now, updatedAt: now };
  listConversations().unshift(created);
  return created;
}
