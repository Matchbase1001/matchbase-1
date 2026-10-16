import { describe, expect, it } from "vitest";
import { isConversationUnread, isConversationUnreadForEmployer, matchesInboxFilter } from "@/lib/chat/inbox";
import type { Conversation } from "@/lib/domain/types";

const base: Conversation = {
  id: "chat_1",
  orgId: "org_1",
  candidateId: "cand_1",
  messages: [],
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

describe("conversation unread", () => {
  it("is unread when the latest message is from the employer and the chat was never opened", () => {
    const conv = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_employer", body: "Hello", at: "2026-10-10T12:00:00.000Z" }],
    };
    expect(isConversationUnread(conv, "usr_candidate")).toBe(true);
  });

  it("is read after the candidate opens the chat", () => {
    const conv = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_employer", body: "Hello", at: "2026-10-10T12:00:00.000Z" }],
      candidateLastReadAt: "2026-10-10T13:00:00.000Z",
    };
    expect(isConversationUnread(conv, "usr_candidate")).toBe(false);
  });

  it("is unread again when a newer employer message arrives", () => {
    const conv = {
      ...base,
      messages: [
        { id: "m1", senderUserId: "usr_employer", body: "Hello", at: "2026-10-10T12:00:00.000Z" },
        { id: "m2", senderUserId: "usr_employer", body: "Following up", at: "2026-10-11T09:00:00.000Z" },
      ],
      candidateLastReadAt: "2026-10-10T13:00:00.000Z",
    };
    expect(isConversationUnread(conv, "usr_candidate")).toBe(true);
  });

  it("is not unread when the candidate sent the latest message", () => {
    const conv = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_candidate", body: "Thanks", at: "2026-10-11T09:00:00.000Z" }],
    };
    expect(isConversationUnread(conv, "usr_candidate")).toBe(false);
  });

  it("is unread for the employer when the candidate replied and the chat was not opened", () => {
    const conv = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_candidate", body: "Thanks", at: "2026-10-11T09:00:00.000Z" }],
    };
    expect(isConversationUnreadForEmployer(conv, ["usr_maya", "usr_daniel"])).toBe(true);
  });

  it("is read for the employer after they open the chat", () => {
    const conv = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_candidate", body: "Thanks", at: "2026-10-11T09:00:00.000Z" }],
      employerLastReadAt: "2026-10-11T10:00:00.000Z",
    };
    expect(isConversationUnreadForEmployer(conv, ["usr_maya", "usr_daniel"])).toBe(false);
  });

  it("is not unread for the employer when a teammate sent the latest message", () => {
    const conv = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_daniel", body: "We'll follow up", at: "2026-10-11T09:00:00.000Z" }],
    };
    expect(isConversationUnreadForEmployer(conv, ["usr_maya", "usr_daniel"])).toBe(false);
  });
});

describe("inbox filters", () => {
  it("filters unread, starred, and read", () => {
    const unread = {
      ...base,
      messages: [{ id: "m1", senderUserId: "usr_employer", body: "Hi", at: "2026-10-11T09:00:00.000Z" }],
    };
    const starred = {
      ...base,
      id: "chat_2",
      candidateStarred: true,
      messages: [{ id: "m1", senderUserId: "usr_candidate", body: "Hi", at: "2026-10-11T09:00:00.000Z" }],
      candidateLastReadAt: "2026-10-11T09:00:00.000Z",
    };
    expect(matchesInboxFilter(unread, "usr_candidate", "unread")).toBe(true);
    expect(matchesInboxFilter(starred, "usr_candidate", "starred")).toBe(true);
    expect(matchesInboxFilter(starred, "usr_candidate", "read")).toBe(true);
    expect(matchesInboxFilter(unread, "usr_candidate", "read")).toBe(false);
  });
});
