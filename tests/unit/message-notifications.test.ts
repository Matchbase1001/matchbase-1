import { describe, expect, it } from "vitest";
import { messageNotificationMatchesConversation } from "@/lib/chat/message-notifications";

describe("messageNotificationMatchesConversation", () => {
  it("matches conversationId query for team messages", () => {
    expect(
      messageNotificationMatchesConversation("/employer/messages/team?conversationId=tc_a", "tc_a"),
    ).toBe(true);
    expect(
      messageNotificationMatchesConversation("/employer/messages/team?conversationId=tc_a", "tc_b"),
    ).toBe(false);
  });

  it("matches /messages/:id path segments used by candidate hiring chat", () => {
    expect(messageNotificationMatchesConversation("/candidate/messages/chat_42", "chat_42")).toBe(true);
    expect(messageNotificationMatchesConversation("/candidate/messages/chat_42", "chat_99")).toBe(false);
  });

  it("does not clear every message notification when scope is a generic crumb", () => {
    expect(messageNotificationMatchesConversation("/employer/messages/team?conversationId=tc_a", "messages")).toBe(false);
    expect(messageNotificationMatchesConversation("/candidate/employee?view=team&conversationId=tc_a", "team")).toBe(false);
    expect(messageNotificationMatchesConversation("/employer/candidates/app_1/chat", "chat")).toBe(false);
  });

  it("opening conversation A leaves conversation B unmatched", () => {
    const hrefA = "/employer/messages/team?conversationId=convo_a";
    const hrefB = "/employer/messages/team?conversationId=convo_b";
    expect(messageNotificationMatchesConversation(hrefA, "convo_a")).toBe(true);
    expect(messageNotificationMatchesConversation(hrefB, "convo_a")).toBe(false);
    expect(messageNotificationMatchesConversation(hrefB, "convo_b")).toBe(true);
  });

  it("matches employee team deep links with conversationId", () => {
    expect(
      messageNotificationMatchesConversation("/candidate/employee?view=team&conversationId=tc_floor", "tc_floor"),
    ).toBe(true);
  });

  it("matches dock deep-link hrefs that open Team messages", () => {
    expect(
      messageNotificationMatchesConversation(
        "/employer/messages/team?conversationId=tch_dock",
        "tch_dock",
      ),
    ).toBe(true);
  });
});
