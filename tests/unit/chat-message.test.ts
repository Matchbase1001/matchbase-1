import { describe, expect, it } from "vitest";
import { applyEdit, applyReaction, applyUnsend, deliveryPhrase, messagePreview, unreadByCount, type MutableMessage } from "@/lib/chat/message";

function message(overrides: Partial<MutableMessage> = {}): MutableMessage {
  return { id: "m1", senderUserId: "usr_a", body: "Hello", at: "2026-10-29T04:00:00.000Z", ...overrides };
}

describe("chat message actions", () => {
  it("edits your own message and marks it edited", () => {
    const item = message();
    applyEdit(item, "usr_a", "Hello there", "2026-10-29T04:05:00.000Z");
    expect(item.body).toBe("Hello there");
    expect(item.editedAt).toBe("2026-10-29T04:05:00.000Z");
  });

  it("refuses an edit of someone else's message", () => {
    expect(() => applyEdit(message(), "usr_b", "Nope", "2026-10-29T04:05:00.000Z")).toThrow(/own messages/);
  });

  it("unsends and clears attachments", () => {
    const item = message({ attachments: [{ id: "a1", fileName: "photo.png", mimeType: "image/png", sizeBytes: 10, storageKey: "chat/photo.png", kind: "image" }] });
    const removed = applyUnsend(item, "usr_a", "2026-10-29T04:06:00.000Z");
    expect(removed).toHaveLength(1);
    expect(item.unsentAt).toBe("2026-10-29T04:06:00.000Z");
    expect(item.body).toBe("");
    expect(messagePreview(item)).toBe("Message unsent");
  });

  it("toggles only thumbs up and heart", () => {
    const item = message();
    applyReaction(item, "usr_b", "👍");
    applyReaction(item, "usr_b", "❤️");
    applyReaction(item, "usr_b", "👍");
    expect(item.reactions).toEqual([{ userId: "usr_b", emoji: "❤️" }]);
    expect(() => applyReaction(item, "usr_b", "😂")).toThrow(/isn't available/);
  });

  it("describes delivery with a short age", () => {
    const at = "2026-10-29T04:00:00.000Z";
    const now = new Date(at).getTime() + 60_000;
    expect(deliveryPhrase("sending", at, now)).toBe("Sending…");
    expect(deliveryPhrase("failed", at, now)).toBe("Not sent");
    expect(deliveryPhrase("sent", at, now)).toBe("Sent 1m ago");
    expect(deliveryPhrase("read", at, now)).toBe("Read 1m ago");
  });

  it("counts everyone except the sender, then drops as people read", () => {
    const at = "2026-12-10T12:00:00.000Z";
    const members = ["me", "a", "b", "c", "d"];
    expect(unreadByCount(members, { me: at }, "me", at)).toBe(4);
    expect(unreadByCount(members, { me: at, a: "2026-12-10T12:01:00.000Z" }, "me", at)).toBe(3);
    expect(unreadByCount(members, { me: at, a: at, b: at }, "me", at)).toBe(2);
    expect(unreadByCount(["me", "a"], { a: at }, "me", at)).toBe(0);
  });
});
