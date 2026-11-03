import { describe, expect, it } from "vitest";
import {
  chatMessageToSnake,
  findIdempotentMessage,
  mapChatMessageRow,
  mapHiringConversationRow,
  mapTeamConversationRow,
} from "@/lib/chat/messaging-map";

describe("messaging-map", () => {
  it("maps a rich hiring message row (snake_case) to ChatMessage", () => {
    const message = mapChatMessageRow({
      id: "msg_1",
      sender_user_id: "usr_a",
      body: "Hello",
      created_at: "2026-11-03T01:00:00.000Z",
      client_id: "op-1",
      edited_at: "2026-11-03T01:05:00.000Z",
      pinned: true,
      reactions: [{ userId: "usr_b", emoji: "👍" }],
      attachments: [
        {
          id: "att_1",
          fileName: "a.pdf",
          mimeType: "application/pdf",
          sizeBytes: 12,
          storageKey: "org_x_chat_1/file_1.pdf",
          kind: "file",
        },
      ],
    });
    expect(message).toMatchObject({
      id: "msg_1",
      senderUserId: "usr_a",
      body: "Hello",
      clientId: "op-1",
      editedAt: "2026-11-03T01:05:00.000Z",
      pinned: true,
    });
    expect(message.reactions).toEqual([{ userId: "usr_b", emoji: "👍" }]);
    expect(message.attachments?.[0]?.storageKey).toBe("org_x_chat_1/file_1.pdf");
  });

  it("round-trips chatMessageToSnake for durable columns", () => {
    const snake = chatMessageToSnake({
      id: "msg_2",
      senderUserId: "usr_a",
      body: "Ping",
      at: "2026-11-03T02:00:00.000Z",
      clientId: "op-2",
      forwarded: true,
    });
    expect(snake).toMatchObject({
      id: "msg_2",
      sender_user_id: "usr_a",
      body: "Ping",
      created_at: "2026-11-03T02:00:00.000Z",
      client_id: "op-2",
      forwarded: true,
    });
  });

  it("maps hiring conversation meta including last-read and stars", () => {
    const conv = mapHiringConversationRow({
      id: "chat_1",
      org_id: "org_1",
      candidate_id: "cand_1",
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-02T00:00:00.000Z",
      candidate_starred: true,
      employer_last_read_at: "2026-11-02T00:00:00.000Z",
    });
    expect(conv.candidateStarred).toBe(true);
    expect(conv.employerLastReadAt).toBe("2026-11-02T00:00:00.000Z");
    expect(conv.messages).toEqual([]);
  });

  it("maps team conversation members and lastReadBy", () => {
    const c = mapTeamConversationRow({
      id: "tch_1",
      org_id: "org_1",
      kind: "direct",
      member_user_ids: ["usr_a", "usr_b"],
      last_read_by: { usr_a: "2026-11-03T00:00:00.000Z" },
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-03T00:00:00.000Z",
    });
    expect(c.memberUserIds).toEqual(["usr_a", "usr_b"]);
    expect(c.lastReadBy.usr_a).toBe("2026-11-03T00:00:00.000Z");
  });

  it("finds idempotent messages by clientId + sender", () => {
    const messages = [
      { id: "m1", senderUserId: "usr_a", clientId: "op-1", body: "a", at: "t1" },
      { id: "m2", senderUserId: "usr_b", clientId: "op-1", body: "b", at: "t2" },
    ];
    expect(findIdempotentMessage(messages, "usr_a", "op-1")?.id).toBe("m1");
    expect(findIdempotentMessage(messages, "usr_a", "op-missing")).toBeUndefined();
    expect(findIdempotentMessage(messages, "usr_a", undefined)).toBeUndefined();
  });
});
