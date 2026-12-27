import "server-only";
import type { Conversation } from "@/lib/domain/types";
import type { TeamConversation } from "@/lib/domain/workforce";
import { getMessagingRepo, getTeamMessagingRepo } from "@/server/db";
import { requestCache } from "@/server/request-cache";

const cachedHiringConversations = requestCache(async (orgId: string | null, candidateId: string | null): Promise<Conversation[]> => {
  return getMessagingRepo().listHiringConversations({
    ...(orgId ? { orgId } : {}),
    ...(candidateId ? { candidateId } : {}),
  });
});

const cachedTeamConversations = requestCache(async (orgId: string): Promise<TeamConversation[]> => {
  return getTeamMessagingRepo().listTeamConversations({ orgId });
});

export async function listConversations(opts?: {
  orgId?: string;
  candidateId?: string;
}): Promise<Conversation[]> {
  return cachedHiringConversations(opts?.orgId ?? null, opts?.candidateId ?? null);
}

export async function listTeamConversationsForOrg(orgId: string): Promise<TeamConversation[]> {
  return cachedTeamConversations(orgId);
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
