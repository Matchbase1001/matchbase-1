import { describe, expect, it } from "vitest";
import {
  clearDraft,
  draftForConversation,
  emptyComposerDraft,
  isNearBottom,
  newClientOpId,
  patchDraft,
  scrollTopAfterPrepend,
  shouldSendOnEnter,
  shouldStickScroll,
} from "@/lib/chat/thread-ux";

describe("composer draft keying", () => {
  it("isolates drafts per conversation id", () => {
    let drafts = patchDraft({}, "c1", { text: "hello A" });
    drafts = patchDraft(drafts, "c2", { text: "hello B", files: [] });
    expect(draftForConversation(drafts, "c1").text).toBe("hello A");
    expect(draftForConversation(drafts, "c2").text).toBe("hello B");
    expect(draftForConversation(drafts, "missing")).toEqual(emptyComposerDraft());
  });

  it("clears only the target conversation draft", () => {
    let drafts = patchDraft({}, "c1", { text: "keep" });
    drafts = patchDraft(drafts, "c2", { text: "drop" });
    drafts = clearDraft(drafts, "c2");
    expect(draftForConversation(drafts, "c1").text).toBe("keep");
    expect(draftForConversation(drafts, "c2").text).toBe("");
  });
});

describe("client op ids", () => {
  it("creates stable unique ids for retries", () => {
    const a = newClientOpId(1_700_000_000_000);
    const b = newClientOpId(1_700_000_000_000);
    expect(a).toMatch(/^1700000000000-[a-z0-9]+$/);
    expect(a).not.toBe(b);
  });
});

describe("IME-safe Enter", () => {
  it("sends on plain Enter", () => {
    expect(shouldSendOnEnter({ key: "Enter", shiftKey: false })).toBe(true);
  });

  it("allows Shift+Enter for newlines", () => {
    expect(shouldSendOnEnter({ key: "Enter", shiftKey: true })).toBe(false);
  });

  it("ignores Enter during IME composition", () => {
    expect(shouldSendOnEnter({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
    expect(shouldSendOnEnter({ key: "Enter", shiftKey: false, nativeEvent: { isComposing: true } })).toBe(false);
    expect(shouldSendOnEnter({ key: "Enter", shiftKey: false, nativeEvent: { keyCode: 229 } })).toBe(false);
  });
});

describe("scroll helpers", () => {
  it("detects near-bottom within the threshold", () => {
    expect(isNearBottom({ scrollTop: 900, scrollHeight: 1000, clientHeight: 100 }, 80)).toBe(true);
    expect(isNearBottom({ scrollTop: 100, scrollHeight: 1000, clientHeight: 100 }, 80)).toBe(false);
  });

  it("preserves anchor when earlier history is prepended", () => {
    expect(scrollTopAfterPrepend(800, 120, 1200)).toBe(520);
  });

  it("sticks on own send or near-bottom incoming, not on history/switch", () => {
    expect(shouldStickScroll({ nearBottom: false, reason: "own-send" })).toBe(true);
    expect(shouldStickScroll({ nearBottom: true, reason: "incoming" })).toBe(true);
    expect(shouldStickScroll({ nearBottom: false, reason: "incoming" })).toBe(false);
    expect(shouldStickScroll({ nearBottom: true, reason: "history" })).toBe(false);
    expect(shouldStickScroll({ nearBottom: true, reason: "switch" })).toBe(false);
  });
});
