import "server-only";
import type { ChatMessage, Conversation } from "@/lib/domain/types";
import type { TeamConversation } from "@/lib/domain/workforce";
import { findIdempotentMessage } from "@/lib/chat/messaging-map";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { StorageError } from "./errors";
import type { AppendMessageResult, HiringConversationMeta, MessagingRepo } from "./messaging-repo";

function hiringList(): Conversation[] {
  const state = db();
  state.conversations ??= [];
  return state.conversations;
}

function teamList(): TeamConversation[] {
  const state = db();
  state.teamConversations ??= [];
  return state.teamConversations;
}

function touchHiring(conv: Conversation, message: ChatMessage): AppendMessageResult {
  const existing = findIdempotentMessage(conv.messages, message.senderUserId, message.clientId);
  if (existing) return { created: false, message: existing, conversation: conv };
  conv.messages.push(message);
  conv.updatedAt = message.at;
  commit();
  return { created: true, message, conversation: conv };
}

function touchTeam(conv: TeamConversation, message: ChatMessage): AppendMessageResult {
  const existing = findIdempotentMessage(conv.messages, message.senderUserId, message.clientId);
  if (existing) return { created: false, message: existing, conversation: conv };
  conv.messages.push(message);
  conv.updatedAt = message.at;
  commit();
  return { created: true, message, conversation: conv };
}

export function createDemoMessagingRepo(): MessagingRepo {
  return {
    async listHiringConversations(opts) {
      return hiringList().filter((c) => {
        if (opts?.orgId && c.orgId !== opts.orgId) return false;
        if (opts?.candidateId && c.candidateId !== opts.candidateId) return false;
        return true;
      });
    },

    async getHiringConversation(id) {
      return hiringList().find((c) => c.id === id) ?? null;
    },

    async ensureHiringConversation(orgId, candidateId) {
      const existing = hiringList().find((c) => c.orgId === orgId && c.candidateId === candidateId);
      if (existing) return existing;
      const now = new Date().toISOString();
      const created: Conversation = {
        id: newId("chat"),
        orgId,
        candidateId,
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
      hiringList().unshift(created);
      commit();
      return created;
    },

    async updateHiringConversationMeta(meta: HiringConversationMeta) {
      const conv = hiringList().find((c) => c.id === meta.id);
      if (!conv) throw new StorageError("Hiring conversation not found.", "forbidden");
      conv.candidateStarred = meta.candidateStarred;
      conv.employerStarred = meta.employerStarred;
      conv.candidateLastReadAt = meta.candidateLastReadAt;
      conv.employerLastReadAt = meta.employerLastReadAt;
      conv.updatedAt = meta.updatedAt;
      commit();
      return conv;
    },

    async appendHiringMessage(conversationId, message) {
      const conv = hiringList().find((c) => c.id === conversationId);
      if (!conv) throw new StorageError("Hiring conversation not found.", "forbidden");
      return touchHiring(conv, message);
    },

    async updateHiringMessage(conversationId, message) {
      const conv = hiringList().find((c) => c.id === conversationId);
      if (!conv) throw new StorageError("Hiring conversation not found.", "forbidden");
      const idx = conv.messages.findIndex((m) => m.id === message.id);
      if (idx < 0) throw new StorageError("Message not found.", "forbidden");
      conv.messages[idx] = message;
      conv.updatedAt = message.editedAt ?? message.unsentAt ?? new Date().toISOString();
      commit();
      return message;
    },

    async listTeamConversations(opts) {
      return teamList().filter((c) => !opts?.orgId || c.orgId === opts.orgId);
    },

    async getTeamConversation(id) {
      return teamList().find((c) => c.id === id) ?? null;
    },

    async upsertTeamConversation(c) {
      const list = teamList();
      const idx = list.findIndex((x) => x.id === c.id);
      if (idx >= 0) {
        const prev = list[idx]!;
        list[idx] = {
          ...c,
          // Preserve message history unless the caller is creating fresh.
          messages: prev.messages.length && !c.messages.length ? prev.messages : c.messages.length ? c.messages : prev.messages,
        };
      } else {
        list.unshift(c);
      }
      commit();
      return list.find((x) => x.id === c.id)!;
    },

    async appendTeamMessage(conversationId, message) {
      const conv = teamList().find((c) => c.id === conversationId);
      if (!conv) throw new StorageError("Team conversation not found.", "forbidden");
      return touchTeam(conv, message);
    },

    async updateTeamMessage(conversationId, message) {
      const conv = teamList().find((c) => c.id === conversationId);
      if (!conv) throw new StorageError("Team conversation not found.", "forbidden");
      const idx = conv.messages.findIndex((m) => m.id === message.id);
      if (idx < 0) throw new StorageError("Message not found.", "forbidden");
      conv.messages[idx] = message;
      conv.updatedAt = message.editedAt ?? message.unsentAt ?? new Date().toISOString();
      commit();
      return message;
    },

    async updateTeamConversationMeta(conversationId, patch) {
      const conv = teamList().find((c) => c.id === conversationId);
      if (!conv) throw new StorageError("Team conversation not found.", "forbidden");
      if (patch.memberUserIds) conv.memberUserIds = patch.memberUserIds;
      if (patch.lastReadBy) conv.lastReadBy = patch.lastReadBy;
      if (patch.title !== undefined) conv.title = patch.title;
      conv.updatedAt = patch.updatedAt;
      commit();
      return conv;
    },
  };
}

export const demoMessagingRepo = createDemoMessagingRepo();
