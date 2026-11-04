import { describe, expect, it } from "vitest";
import {
  MESSAGING_DENIAL,
  classifyMessagingDenial,
  isMessagingRevokedDenial,
  isMessagingSessionDenial,
} from "@/lib/chat/messaging-denial";
import { chatAttachmentBelongsToConversation, chatAttachmentFolderId } from "@/server/services/chat-attachments";

describe("messaging denial paths", () => {
  it("classifies session expiry for reconnect", () => {
    expect(classifyMessagingDenial(MESSAGING_DENIAL.sessionExpired)).toBe("sessionExpired");
    expect(isMessagingSessionDenial(MESSAGING_DENIAL.sessionExpired)).toBe(true);
    expect(isMessagingSessionDenial("Sign in to send a message.")).toBe(true);
    expect(isMessagingRevokedDenial(MESSAGING_DENIAL.sessionExpired)).toBe(false);
  });

  it("classifies revoked hiring access (retry will not help)", () => {
    expect(classifyMessagingDenial(MESSAGING_DENIAL.revokedAccess)).toBe("revokedAccess");
    expect(isMessagingRevokedDenial(MESSAGING_DENIAL.revokedAccess)).toBe(true);
    expect(isMessagingRevokedDenial(MESSAGING_DENIAL.noWorkplaceAccess)).toBe(true);
    expect(isMessagingSessionDenial(MESSAGING_DENIAL.revokedAccess)).toBe(false);
  });

  it("classifies not-found without treating it as session expiry", () => {
    expect(classifyMessagingDenial(MESSAGING_DENIAL.notFound)).toBe("notFound");
    expect(isMessagingSessionDenial(MESSAGING_DENIAL.notFound)).toBe(false);
    expect(isMessagingRevokedDenial(MESSAGING_DENIAL.notFound)).toBe(false);
  });

  it("maps soft legacy strings so existing action copy still classifies", () => {
    expect(classifyMessagingDenial("You can't send messages in this chat.")).toBe("revokedAccess");
    expect(classifyMessagingDenial("This chat could not be found.")).toBe("notFound");
    expect(classifyMessagingDenial("Sign in required.")).toBe("sessionExpired");
  });
});

describe("chat attachment key scoping", () => {
  it("builds org-prefixed folders and accepts matching keys", () => {
    const folder = chatAttachmentFolderId("org_acme", "chat_42");
    expect(folder).toBe("org_acme_chat_42");
    expect(chatAttachmentBelongsToConversation(`${folder}/file_1.pdf`, "chat_42")).toBe(true);
    expect(chatAttachmentBelongsToConversation("chat_42/file_1.pdf", "chat_42")).toBe(true);
    expect(chatAttachmentBelongsToConversation(`${folder}/file_1.pdf`, "chat_other")).toBe(false);
    expect(chatAttachmentBelongsToConversation("../escape/file_1.pdf", "chat_42")).toBe(false);
  });
});
