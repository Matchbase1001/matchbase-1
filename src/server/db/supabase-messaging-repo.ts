import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChatMessage, Conversation } from "@/lib/domain/types";
import type { TeamConversation } from "@/lib/domain/workforce";
import {
  chatMessageToSnake,
  mapChatMessageRow,
  mapHiringConversationRow,
  mapTeamConversationRow,
} from "@/lib/chat/messaging-map";
import { newId } from "@/server/util/ids";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { StorageError } from "./errors";
import type { AppendMessageResult, HiringConversationMeta, MessagingRepo } from "./messaging-repo";

function mapUnavailable(err: { message?: string; code?: string } | null, action: string): never {
  throw new StorageError(`Supabase ${action} failed: ${err?.message ?? "unknown error"}`, "unavailable", { cause: err });
}

function mapForbidden(err: { message?: string } | null, action: string): never {
  throw new StorageError(`Supabase ${action} forbidden: ${err?.message ?? "RLS denied"}`, "forbidden", { cause: err });
}

function throwFromPostgrest(err: { message?: string; code?: string } | null, action: string): never {
  if (err?.code === "42501" || /permission|rls|policy/i.test(err?.message ?? "")) mapForbidden(err, action);
  if (err?.code === "23505") {
    throw new StorageError(`Supabase ${action} conflict: ${err.message}`, "conflict", { cause: err });
  }
  mapUnavailable(err, action);
}

async function client(useServiceRole = false): Promise<SupabaseClient> {
  try {
    return useServiceRole ? serviceClient() : await userClient();
  } catch (err) {
    throw new StorageError(
      err instanceof Error ? err.message : "Supabase client is unavailable",
      "unavailable",
      { cause: err },
    );
  }
}

const MESSAGE_COLUMNS =
  "id, conversation_id, sender_user_id, body, created_at, client_id, edited_at, unsent_at, pinned, forwarded, reply_to_id, reactions, attachments";
const IN_CHUNK = 80;
const PAGE = 1000;

function chunkIds(ids: string[], size = IN_CHUNK): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

async function loadMessagesForConversations(sb: SupabaseClient, table: "conversation_messages" | "team_conversation_messages", conversationIds: string[], action: string): Promise<Map<string, ChatMessage[]>> {
  const byConversation = new Map<string, ChatMessage[]>();
  for (const id of conversationIds) byConversation.set(id, []);
  if (!conversationIds.length) return byConversation;
  for (const chunk of chunkIds(conversationIds)) {
    let from = 0;
    for (;;) {
      const { data, error } = await sb
        .from(table)
        .select(MESSAGE_COLUMNS)
        .in("conversation_id", chunk)
        .order("created_at", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throwFromPostgrest(error, action);
      const page = data ?? [];
      for (const row of page) {
        const conversationId = String((row as { conversation_id: string }).conversation_id);
        const list = byConversation.get(conversationId) ?? [];
        list.push(mapChatMessageRow(row as Record<string, unknown>));
        byConversation.set(conversationId, list);
      }
      if (page.length < PAGE) break;
      from += PAGE;
    }
  }
  return byConversation;
}

async function loadHiringMessages(sb: SupabaseClient, conversationId: string): Promise<ChatMessage[]> {
  const grouped = await loadMessagesForConversations(sb, "conversation_messages", [conversationId], "list hiring messages");
  return grouped.get(conversationId) ?? [];
}

async function hydrateHiring(sb: SupabaseClient, row: Record<string, unknown>): Promise<Conversation> {
  const messages = await loadHiringMessages(sb, String(row.id));
  return mapHiringConversationRow(row, messages);
}

async function hydrateHiringRows(sb: SupabaseClient, rows: Record<string, unknown>[]): Promise<Conversation[]> {
  const grouped = await loadMessagesForConversations(
    sb,
    "conversation_messages",
    rows.map((row) => String(row.id)),
    "list hiring messages",
  );
  return rows.map((row) => mapHiringConversationRow(row, grouped.get(String(row.id)) ?? []));
}

async function loadTeamMessages(sb: SupabaseClient, conversationId: string): Promise<ChatMessage[]> {
  const grouped = await loadMessagesForConversations(sb, "team_conversation_messages", [conversationId], "list team messages");
  return grouped.get(conversationId) ?? [];
}

async function hydrateTeam(sb: SupabaseClient, row: Record<string, unknown>): Promise<TeamConversation> {
  const [conversation] = await hydrateTeamRows(sb, [row]);
  return conversation;
}

async function hydrateTeamRows(sb: SupabaseClient, rows: Record<string, unknown>[]): Promise<TeamConversation[]> {
  const grouped = await loadMessagesForConversations(
    sb,
    "team_conversation_messages",
    rows.map((row) => String(row.id)),
    "list team messages",
  );
  return rows.map((row) => {
    const messages = grouped.get(String(row.id)) ?? [];
    // Fall back to legacy jsonb when child table is empty (pre-migration rows).
    if (messages.length === 0 && Array.isArray(row.messages) && row.messages.length > 0) {
      const legacy = (row.messages as Record<string, unknown>[]).map((m) => mapChatMessageRow(m));
      return mapTeamConversationRow(row, legacy);
    }
    return mapTeamConversationRow(row, messages);
  });
}

async function findHiringByClientId(
  sb: SupabaseClient,
  conversationId: string,
  senderUserId: string,
  clientId: string,
): Promise<ChatMessage | null> {
  const { data, error } = await sb
    .from("conversation_messages")
    .select(
      "id, conversation_id, sender_user_id, body, created_at, client_id, edited_at, unsent_at, pinned, forwarded, reply_to_id, reactions, attachments",
    )
    .eq("conversation_id", conversationId)
    .eq("sender_user_id", senderUserId)
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) throwFromPostgrest(error, "lookup hiring message by clientId");
  return data ? mapChatMessageRow(data as Record<string, unknown>) : null;
}

async function findTeamByClientId(
  sb: SupabaseClient,
  conversationId: string,
  senderUserId: string,
  clientId: string,
): Promise<ChatMessage | null> {
  const { data, error } = await sb
    .from("team_conversation_messages")
    .select(
      "id, conversation_id, sender_user_id, body, created_at, client_id, edited_at, unsent_at, pinned, forwarded, reply_to_id, reactions, attachments",
    )
    .eq("conversation_id", conversationId)
    .eq("sender_user_id", senderUserId)
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) throwFromPostgrest(error, "lookup team message by clientId");
  return data ? mapChatMessageRow(data as Record<string, unknown>) : null;
}

/** useServiceRole: only for server paths that have already checked the person may use this room. */
export function createSupabaseMessagingRepo(opts: { useServiceRole?: boolean } = {}): MessagingRepo {
  const svc = opts.useServiceRole === true;
  return {
    async listHiringConversations(opts) {
      const sb = await client(svc);
      let q = sb.from("conversations").select(
        "id, org_id, candidate_id, created_at, updated_at, candidate_starred, employer_starred, candidate_last_read_at, employer_last_read_at, revision",
      );
      if (opts?.orgId) q = q.eq("org_id", opts.orgId);
      if (opts?.candidateId) q = q.eq("candidate_id", opts.candidateId);
      const { data, error } = await q.order("updated_at", { ascending: false });
      if (error) throwFromPostgrest(error, "list hiring conversations");
      return hydrateHiringRows(sb, (data ?? []) as Record<string, unknown>[]);
    },

    async getHiringConversation(id) {
      const sb = await client(svc);
      const { data, error } = await sb
        .from("conversations")
        .select(
          "id, org_id, candidate_id, created_at, updated_at, candidate_starred, employer_starred, candidate_last_read_at, employer_last_read_at, revision",
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get hiring conversation");
      if (!data) return null;
      return hydrateHiring(sb, data as Record<string, unknown>);
    },

    async ensureHiringConversation(orgId, candidateId) {
      const sb = await client(svc);
      const { data: existing, error: findErr } = await sb
        .from("conversations")
        .select(
          "id, org_id, candidate_id, created_at, updated_at, candidate_starred, employer_starred, candidate_last_read_at, employer_last_read_at, revision",
        )
        .eq("org_id", orgId)
        .eq("candidate_id", candidateId)
        .maybeSingle();
      if (findErr) throwFromPostgrest(findErr, "find hiring conversation");
      if (existing) return hydrateHiring(sb, existing as Record<string, unknown>);

      const now = new Date().toISOString();
      const id = newId("chat");
      const { data, error } = await sb
        .from("conversations")
        .insert({ id, org_id: orgId, candidate_id: candidateId, created_at: now, updated_at: now })
        .select(
          "id, org_id, candidate_id, created_at, updated_at, candidate_starred, employer_starred, candidate_last_read_at, employer_last_read_at, revision",
        )
        .single();
      if (error) {
        // Unique (org, candidate) race — re-read.
        if (error.code === "23505") {
          const { data: again, error: againErr } = await sb
            .from("conversations")
            .select(
              "id, org_id, candidate_id, created_at, updated_at, candidate_starred, employer_starred, candidate_last_read_at, employer_last_read_at, revision",
            )
            .eq("org_id", orgId)
            .eq("candidate_id", candidateId)
            .single();
          if (againErr) throwFromPostgrest(againErr, "re-read hiring conversation");
          return hydrateHiring(sb, again as Record<string, unknown>);
        }
        throwFromPostgrest(error, "create hiring conversation");
      }
      return mapHiringConversationRow(data as Record<string, unknown>, []);
    },

    async updateHiringConversationMeta(meta: HiringConversationMeta) {
      const sb = await client(svc);
      const { data, error } = await sb
        .from("conversations")
        .update({
          candidate_starred: !!meta.candidateStarred,
          employer_starred: !!meta.employerStarred,
          candidate_last_read_at: meta.candidateLastReadAt ?? null,
          employer_last_read_at: meta.employerLastReadAt ?? null,
          updated_at: meta.updatedAt,
        })
        .eq("id", meta.id)
        .select(
          "id, org_id, candidate_id, created_at, updated_at, candidate_starred, employer_starred, candidate_last_read_at, employer_last_read_at, revision",
        )
        .single();
      if (error) throwFromPostgrest(error, "update hiring conversation meta");
      return hydrateHiring(sb, data as Record<string, unknown>);
    },

    async appendHiringMessage(conversationId, message) {
      const sb = await client(svc);
      if (message.clientId) {
        const prior = await findHiringByClientId(sb, conversationId, message.senderUserId, message.clientId);
        if (prior) {
          const conv = await this.getHiringConversation(conversationId);
          if (!conv) throw new StorageError("Hiring conversation not found.", "forbidden");
          return { created: false, message: prior, conversation: conv };
        }
      }

      const snake = chatMessageToSnake(message);
      const { error } = await sb.from("conversation_messages").insert({
        ...snake,
        conversation_id: conversationId,
      });
      if (error) {
        if (error.code === "23505" && message.clientId) {
          const prior = await findHiringByClientId(sb, conversationId, message.senderUserId, message.clientId);
          const conv = await this.getHiringConversation(conversationId);
          if (prior && conv) return { created: false, message: prior, conversation: conv };
        }
        throwFromPostgrest(error, "append hiring message");
      }

      await sb.from("conversations").update({ updated_at: message.at }).eq("id", conversationId);
      const conv = await this.getHiringConversation(conversationId);
      if (!conv) throw new StorageError("Hiring conversation not found after insert.", "unavailable");
      return { created: true, message, conversation: conv };
    },

    async updateHiringMessage(conversationId, message) {
      const sb = await client(svc);
      const snake = chatMessageToSnake(message);
      const { data, error } = await sb
        .from("conversation_messages")
        .update({
          body: snake.body,
          edited_at: snake.edited_at,
          unsent_at: snake.unsent_at,
          pinned: snake.pinned,
          forwarded: snake.forwarded,
          reply_to_id: snake.reply_to_id,
          reactions: snake.reactions,
          attachments: snake.attachments,
        })
        .eq("id", message.id)
        .eq("conversation_id", conversationId)
        .select(
          "id, conversation_id, sender_user_id, body, created_at, client_id, edited_at, unsent_at, pinned, forwarded, reply_to_id, reactions, attachments",
        )
        .single();
      if (error) throwFromPostgrest(error, "update hiring message");
      await sb
        .from("conversations")
        .update({ updated_at: message.editedAt ?? message.unsentAt ?? new Date().toISOString() })
        .eq("id", conversationId);
      return mapChatMessageRow(data as Record<string, unknown>);
    },

    async listTeamConversations(opts) {
      const sb = await client(svc);
      let q = sb
        .from("team_conversations")
        .select("id, org_id, kind, workplace_id, title, member_user_ids, messages, last_read_by, created_at, updated_at, revision");
      if (opts?.orgId) q = q.eq("org_id", opts.orgId);
      const { data, error } = await q.order("updated_at", { ascending: false });
      if (error) throwFromPostgrest(error, "list team conversations");
      return hydrateTeamRows(sb, (data ?? []) as Record<string, unknown>[]);
    },

    async getTeamConversation(id) {
      const sb = await client(svc);
      const { data, error } = await sb
        .from("team_conversations")
        .select("id, org_id, kind, workplace_id, title, member_user_ids, messages, last_read_by, created_at, updated_at, revision")
        .eq("id", id)
        .maybeSingle();
      if (error) throwFromPostgrest(error, "get team conversation");
      if (!data) return null;
      return hydrateTeam(sb, data as Record<string, unknown>);
    },

    async upsertTeamConversation(c) {
      const sb = await client(svc);
      const { data: existing, error: findErr } = await sb
        .from("team_conversations")
        .select("id")
        .eq("id", c.id)
        .maybeSingle();
      if (findErr) throwFromPostgrest(findErr, "find team conversation");

      const payload = {
        id: c.id,
        org_id: c.orgId,
        kind: c.kind,
        workplace_id: c.workplaceId ?? null,
        title: c.title ?? null,
        member_user_ids: c.memberUserIds,
        last_read_by: c.lastReadBy,
        created_at: c.createdAt,
        updated_at: c.updatedAt,
        messages: [], // child table is authoritative
      };

      if (existing) {
        const { error } = await sb
          .from("team_conversations")
          .update({
            member_user_ids: payload.member_user_ids,
            last_read_by: payload.last_read_by,
            title: payload.title,
            updated_at: payload.updated_at,
          })
          .eq("id", c.id);
        if (error) throwFromPostgrest(error, "update team conversation");
      } else {
        const { error } = await sb.from("team_conversations").insert(payload);
        if (error) throwFromPostgrest(error, "insert team conversation");
        for (const message of c.messages) {
          const snake = chatMessageToSnake(message);
          const { error: msgErr } = await sb.from("team_conversation_messages").insert({
            ...snake,
            conversation_id: c.id,
          });
          if (msgErr && msgErr.code !== "23505") throwFromPostgrest(msgErr, "seed team message");
        }
      }
      const loaded = await this.getTeamConversation(c.id);
      if (!loaded) throw new StorageError("Team conversation missing after upsert.", "unavailable");
      return loaded;
    },

    async appendTeamMessage(conversationId, message) {
      const sb = await client(svc);
      if (message.clientId) {
        const prior = await findTeamByClientId(sb, conversationId, message.senderUserId, message.clientId);
        if (prior) {
          const conv = await this.getTeamConversation(conversationId);
          if (!conv) throw new StorageError("Team conversation not found.", "forbidden");
          return { created: false, message: prior, conversation: conv };
        }
      }

      const snake = chatMessageToSnake(message);
      const { error } = await sb.from("team_conversation_messages").insert({
        ...snake,
        conversation_id: conversationId,
      });
      if (error) {
        if (error.code === "23505" && message.clientId) {
          const prior = await findTeamByClientId(sb, conversationId, message.senderUserId, message.clientId);
          const conv = await this.getTeamConversation(conversationId);
          if (prior && conv) return { created: false, message: prior, conversation: conv };
        }
        throwFromPostgrest(error, "append team message");
      }

      await sb.from("team_conversations").update({ updated_at: message.at }).eq("id", conversationId);
      const conv = await this.getTeamConversation(conversationId);
      if (!conv) throw new StorageError("Team conversation not found after insert.", "unavailable");
      return { created: true, message, conversation: conv };
    },

    async updateTeamMessage(conversationId, message) {
      const sb = await client(svc);
      const snake = chatMessageToSnake(message);
      const { data, error } = await sb
        .from("team_conversation_messages")
        .update({
          body: snake.body,
          edited_at: snake.edited_at,
          unsent_at: snake.unsent_at,
          pinned: snake.pinned,
          forwarded: snake.forwarded,
          reply_to_id: snake.reply_to_id,
          reactions: snake.reactions,
          attachments: snake.attachments,
        })
        .eq("id", message.id)
        .eq("conversation_id", conversationId)
        .select(
          "id, conversation_id, sender_user_id, body, created_at, client_id, edited_at, unsent_at, pinned, forwarded, reply_to_id, reactions, attachments",
        )
        .single();
      if (error) throwFromPostgrest(error, "update team message");
      await sb
        .from("team_conversations")
        .update({ updated_at: message.editedAt ?? message.unsentAt ?? new Date().toISOString() })
        .eq("id", conversationId);
      return mapChatMessageRow(data as Record<string, unknown>);
    },

    async updateTeamConversationMeta(conversationId, patch, opts) {
      const sb = await client(svc);
      if (opts?.expectedRevision !== undefined) {
        const { data: cur, error: curErr } = await sb
          .from("team_conversations")
          .select("revision")
          .eq("id", conversationId)
          .single();
        if (curErr) throwFromPostgrest(curErr, "read team conversation revision");
        if ((cur as { revision?: number } | null)?.revision !== opts.expectedRevision) {
          throw new StorageError("Team conversation changed since you loaded it (revision conflict).", "conflict");
        }
      }

      const update: Record<string, unknown> = { updated_at: patch.updatedAt };
      if (patch.memberUserIds) update.member_user_ids = patch.memberUserIds;
      if (patch.lastReadBy) update.last_read_by = patch.lastReadBy;
      if (patch.title !== undefined) update.title = patch.title;
      if (opts?.expectedRevision !== undefined) update.revision = opts.expectedRevision + 1;

      const { error } = await sb.from("team_conversations").update(update).eq("id", conversationId);
      if (error) throwFromPostgrest(error, "update team conversation meta");
      const loaded = await this.getTeamConversation(conversationId);
      if (!loaded) throw new StorageError("Team conversation not found.", "forbidden");
      return loaded;
    },
  };
}
