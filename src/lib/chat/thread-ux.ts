/** Pure helpers for Messenger-style thread UX: drafts, send ops, scroll, IME Enter. */

export type ThreadDelivery = "sending" | "sent" | "read" | "failed";

export interface ComposerReply {
  id: string;
  senderName: string;
  body: string;
}

export interface ComposerDraft {
  text: string;
  cursor: number;
  files: File[];
  reply: ComposerReply | null;
}

export interface PendingSendPayload {
  body: string;
  replyToId?: string;
  files: File[];
  clientId: string;
  conversationId: string;
}

export function emptyComposerDraft(): ComposerDraft {
  return { text: "", cursor: 0, files: [], reply: null };
}

/** Stable client/op id for optimistic sends and server-side dedupe retries. */
export function newClientOpId(now = Date.now()): string {
  return `${now}-${Math.random().toString(36).slice(2, 10)}`;
}

export function draftForConversation(
  drafts: Record<string, ComposerDraft | undefined>,
  conversationId: string,
): ComposerDraft {
  return drafts[conversationId] ?? emptyComposerDraft();
}

export function patchDraft(
  drafts: Record<string, ComposerDraft | undefined>,
  conversationId: string,
  patch: Partial<ComposerDraft>,
): Record<string, ComposerDraft | undefined> {
  const current = draftForConversation(drafts, conversationId);
  return { ...drafts, [conversationId]: { ...current, ...patch } };
}

export function clearDraft(
  drafts: Record<string, ComposerDraft | undefined>,
  conversationId: string,
): Record<string, ComposerDraft | undefined> {
  return { ...drafts, [conversationId]: emptyComposerDraft() };
}

/** sessionStorage key for text-only drafts (no files/credentials). Scoped per signed-in user + conversation. */
export function composerDraftStorageKey(userId: string, conversationId: string): string {
  return `mb.chat.draft.v1:${userId}:${conversationId}`;
}

export function readStoredComposerText(userId: string | undefined, conversationId: string): string {
  if (!userId || typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(composerDraftStorageKey(userId, conversationId)) ?? "";
  } catch {
    return "";
  }
}

export function writeStoredComposerText(userId: string | undefined, conversationId: string, text: string): void {
  if (!userId || typeof window === "undefined") return;
  try {
    const key = composerDraftStorageKey(userId, conversationId);
    if (!text.trim()) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, text.slice(0, 8000));
  } catch {
    /* private mode / quota — drafts stay in memory only */
  }
}

export function clearStoredComposerText(userId: string | undefined, conversationId: string): void {
  if (!userId || typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(composerDraftStorageKey(userId, conversationId));
  } catch {
    /* ignore */
  }
}

/** Enter sends; Shift+Enter newline; ignore while IME composition is active (keyCode 229). */
export function shouldSendOnEnter(event: {
  key: string;
  shiftKey: boolean;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
  isComposing?: boolean;
}): boolean {
  if (event.key !== "Enter" || event.shiftKey) return false;
  if (event.isComposing || event.nativeEvent?.isComposing) return false;
  if (event.nativeEvent?.keyCode === 229) return false;
  return true;
}

const NEAR_BOTTOM_PX = 80;

export function isNearBottom(el: { scrollTop: number; scrollHeight: number; clientHeight: number }, thresholdPx = NEAR_BOTTOM_PX): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= thresholdPx;
}

/**
 * After history prepend, keep the same messages under the viewport by restoring
 * the delta in scrollHeight.
 */
export function scrollTopAfterPrepend(prevScrollHeight: number, prevScrollTop: number, nextScrollHeight: number): number {
  return nextScrollHeight - prevScrollHeight + prevScrollTop;
}

export function shouldStickScroll(opts: {
  nearBottom: boolean;
  reason: "own-send" | "incoming" | "history" | "switch";
}): boolean {
  if (opts.reason === "history" || opts.reason === "switch") return false;
  if (opts.reason === "own-send") return true;
  return opts.nearBottom;
}

export function growTextarea(el: HTMLTextAreaElement, maxPx = 160): void {
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, maxPx)}px`;
}
