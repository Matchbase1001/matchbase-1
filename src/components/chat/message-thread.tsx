"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Forward, Image as ImageIcon, MoreHorizontal, Paperclip, Pencil, Pin, Reply, RotateCcw, Smile, SmilePlus, X } from "lucide-react";
import { toast } from "sonner";
import { COMPOSER_EMOJIS, MAX_CHAT_FILES, MAX_CHAT_MESSAGE_BYTES, MAX_MESSAGE_CHARS, REACTION_EMOJIS, chatFileSelectionError, type ReactionEmoji, type ThreadMessage } from "@/lib/chat/message";
import {
  clearDraft,
  clearStoredComposerText,
  readStoredComposerText,
  writeStoredComposerText,
  draftForConversation,
  growTextarea,
  isNearBottom,
  newClientOpId,
  patchDraft,
  scrollTopAfterPrepend,
  shouldSendOnEnter,
  shouldStickScroll,
  type ComposerDraft,
  type PendingSendPayload,
} from "@/lib/chat/thread-ux";
import { PROFILE_PHOTO_ACCEPT } from "@/lib/profile-photo";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";
import { MAX_PHOTO_REQUEST_BYTES, preparePhotoForUpload } from "@/lib/profile-photo";

type Act = { ok: true } | { ok: false; error: string };
type SendInput = { body: string; replyToId?: string; files: File[]; clientId: string };

const FILE_ACCEPT = ".pdf,.docx,.txt,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv";

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

function localId(clientId: string) {
  return `local-${clientId}`;
}

function sentClock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
}

function buildPending(payload: PendingSendPayload, memberCount?: number): ThreadMessage {
  return {
    id: localId(payload.clientId),
    body: payload.body,
    at: new Date().toISOString(),
    side: "right",
    own: true,
    senderName: "You",
    unreadBy: memberCount && memberCount > 1 ? memberCount - 1 : undefined,
    reactions: [],
    attachments: payload.files.map((file, index) => ({
      id: `${payload.clientId}-${index}`,
      fileName: file.name,
      kind: file.type.startsWith("image/") ? "image" : "file",
      href: URL.createObjectURL(file),
    })),
    replyTo: undefined,
    delivery: "sending",
  };
}

/**
 * Shared message thread for hiring + workplace rooms.
 * Drafts, optimistic sends, and busy state are keyed by conversationId so switching
 * chats never leaks composer or in-flight results. No typing/online indicators —
 * parents refresh via actions and optional polling.
 */
export function MessageThread({
  conversationId,
  messages,
  forwardTargets,
  fill,
  hasEarlier,
  onLoadEarlier,
  onSend,
  onEdit,
  onUnsend,
  onPin,
  onReact,
  onForward,
  draftUserId,
  seedDraft,
  memberCount,
}: {
  conversationId: string;
  messages: ThreadMessage[];
  forwardTargets: { id: string; label: string }[];
  /** Fill a fixed-height pane and scroll inside it. */
  fill?: boolean;
  /** Older history exists beyond the currently loaded page. */
  hasEarlier?: boolean;
  onLoadEarlier?: () => Promise<Act>;
  onSend: (input: SendInput) => Promise<Act>;
  onEdit: (messageId: string, body: string) => Promise<Act>;
  onUnsend: (messageId: string) => Promise<Act>;
  onPin: (messageId: string) => Promise<Act>;
  onReact: (messageId: string, emoji: ReactionEmoji) => Promise<Act>;
  onForward: (messageId: string, targetId: string) => Promise<Act>;
  /**
   * Signed-in user id for sessionStorage draft scoping.
   * Text-only drafts survive ordinary navigation within the tab; files are never stored.
   */
  draftUserId?: string;
  /** Prefills an empty composer, for example when opening chat from an application. */
  seedDraft?: string;
  /** People in this room, including the viewer. Used for the unread count on a message that is still sending. */
  memberCount?: number;
}) {
  const uid = useId();
  const [drafts, setDrafts] = useState<Record<string, ComposerDraft | undefined>>({});
  const [outgoingById, setOutgoingById] = useState<Record<string, ThreadMessage[]>>({});
  const [payloadsByLocalId, setPayloadsByLocalId] = useState<Record<string, PendingSendPayload>>({});
  const [editingById, setEditingById] = useState<Record<string, { messageId: string; draft: string } | undefined>>({});
  const [busyById, setBusyById] = useState<Record<string, number>>({});
  const [loadingEarlierById, setLoadingEarlierById] = useState<Record<string, boolean>>({});
  const [unsendId, setUnsendId] = useState<string | null>(null);
  const [forwardingId, setForwardingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [newBelow, setNewBelow] = useState(false);

  const listRef = useRef<HTMLOListElement>(null);
  const endRef = useRef<HTMLLIElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const nearBottomRef = useRef(true);
  const pendingScrollReason = useRef<"own-send" | "incoming" | "history" | "switch" | null>("switch");
  const prevConversationId = useRef(conversationId);
  const prevServerCount = useRef(messages.length);
  const historyAnchor = useRef<{ height: number; top: number } | null>(null);

  const draft = draftForConversation(drafts, conversationId);
  const outgoing = outgoingById[conversationId] ?? [];
  const editing = editingById[conversationId];
  const busy = (busyById[conversationId] ?? 0) > 0;
  const loadingEarlier = !!loadingEarlierById[conversationId];
  const shown = [...messages, ...outgoing];

  useEffect(() => {
    const switched = prevConversationId.current !== conversationId;
    if (switched) {
      prevConversationId.current = conversationId;
      prevServerCount.current = messages.length;
      nearBottomRef.current = true;
      setNewBelow(false);
    }
    // Bottom-align on first paint and whenever the open conversation changes.
    if (switched || pendingScrollReason.current === "switch") {
      pendingScrollReason.current = null;
      requestAnimationFrame(() => {
        endRef.current?.scrollIntoView({ block: "end" });
        nearBottomRef.current = true;
      });
    }
  }, [conversationId, messages.length]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;

    if (historyAnchor.current) {
      const { height, top } = historyAnchor.current;
      historyAnchor.current = null;
      list.scrollTop = scrollTopAfterPrepend(height, top, list.scrollHeight);
      pendingScrollReason.current = null;
      return;
    }

    const reason = pendingScrollReason.current;
    const serverGrew = messages.length > prevServerCount.current;
    prevServerCount.current = messages.length;

    if (reason === "own-send" || (reason !== "history" && reason !== "switch" && shouldStickScroll({ nearBottom: nearBottomRef.current, reason: reason ?? "incoming" }))) {
      endRef.current?.scrollIntoView({ block: "end" });
      setNewBelow(false);
      nearBottomRef.current = true;
    } else if (serverGrew && !nearBottomRef.current) {
      setNewBelow(true);
    }
    pendingScrollReason.current = null;
  }, [shown.length, messages, conversationId]);

  useEffect(() => {
    if (composerRef.current) growTextarea(composerRef.current);
  }, [draft.text, conversationId]);

  // Restore text-only draft when opening a conversation (files never persisted).
  useEffect(() => {
    if (!draftUserId || !conversationId) return;
    const stored = readStoredComposerText(draftUserId, conversationId);
    if (!stored) return;
    setDrafts((d) => {
      const current = draftForConversation(d, conversationId);
      if (current.text) return d;
      return patchDraft(d, conversationId, { text: stored, cursor: stored.length });
    });
  }, [draftUserId, conversationId]);

  useEffect(() => {
    if (!seedDraft || !conversationId) return;
    setDrafts((d) => {
      const current = draftForConversation(d, conversationId);
      if (current.text) return d;
      return patchDraft(d, conversationId, { text: seedDraft, cursor: seedDraft.length });
    });
  }, [seedDraft, conversationId]);

  useEffect(() => {
    if (!draftUserId || !conversationId) return;
    writeStoredComposerText(draftUserId, conversationId, draft.text);
  }, [draftUserId, conversationId, draft.text]);

  const fail = (res: Act) => {
    if (!res.ok) toast.error(res.error);
    return res.ok;
  };

  const setBusyDelta = (id: string, delta: number) => {
    setBusyById((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? 0) + delta) }));
  };

  const updateOutgoing = (id: string, updater: (items: ThreadMessage[]) => ThreadMessage[]) => {
    setOutgoingById((prev) => ({ ...prev, [id]: updater(prev[id] ?? []) }));
  };

  const addFiles = async (list: FileList | null, kind: "image" | "file") => {
    if (!list?.length) return;
    const picked = [...list];
    const next = [...draft.files];
    let total = next.reduce((n, f) => n + f.size, 0);
    for (const original of picked) {
      if (next.length >= MAX_CHAT_FILES) {
        toast.error("You can attach up to 4 files.");
        break;
      }
      const problem = chatFileSelectionError(original, kind);
      if (problem) {
        toast.error(problem);
        continue;
      }
      let file = original;
      if (kind === "image" && file.size > MAX_PHOTO_REQUEST_BYTES) {
        // Phone photos are often bigger than the host lets one request carry.
        const prepared = await preparePhotoForUpload(file);
        if ("error" in prepared) {
          toast.error(prepared.error);
          continue;
        }
        file = prepared.file;
      }
      if (total + file.size > MAX_CHAT_MESSAGE_BYTES) {
        toast.error("Attachments in one message must add up to 4 MB or less. Send the rest in another message.");
        continue;
      }
      total += file.size;
      next.push(file);
    }
    setDrafts((d) => patchDraft(d, conversationId, { files: next }));
  };

  const insertEmoji = (emoji: string) => {
    setDrafts((d) => {
      const current = draftForConversation(d, conversationId);
      const at = Math.min(current.cursor, current.text.length);
      const next = `${current.text.slice(0, at)}${emoji}${current.text.slice(at)}`.slice(0, MAX_MESSAGE_CHARS);
      return patchDraft(d, conversationId, { text: next, cursor: at + emoji.length });
    });
  };

  const send = async () => {
    const body = draft.text.trim();
    if ((!body && draft.files.length === 0) || busy) return;
    const clientId = newClientOpId();
    const payload: PendingSendPayload = {
      body,
      replyToId: draft.reply?.id,
      files: draft.files,
      clientId,
      conversationId,
    };
    // Capture reply preview before clear
    const replyPreview = draft.reply;
    const pending = buildPending(payload, memberCount);
    if (replyPreview) pending.replyTo = { senderName: replyPreview.senderName, body: replyPreview.body };
    const boundId = conversationId;
    const id = pending.id;
    updateOutgoing(boundId, (items) => [...items, pending]);
    setPayloadsByLocalId((prev) => ({ ...prev, [id]: payload }));
    setDrafts((d) => clearDraft(d, boundId));
    clearStoredComposerText(draftUserId, boundId);
    pendingScrollReason.current = "own-send";

    setBusyDelta(boundId, 1);
    let res: Act;
    try {
      res = await onSend({
        body: payload.body,
        replyToId: payload.replyToId,
        files: payload.files,
        clientId: payload.clientId,
      });
    } catch {
      res = { ok: false, error: "Message could not be sent. Check your connection and retry." };
    }
    setBusyDelta(boundId, -1);

    if (!res.ok) {
      toast.error(res.error);
      // Keep a retryable failed bubble AND restore the composer draft.
      updateOutgoing(boundId, (items) => items.map((item) => (item.id === id ? { ...item, delivery: "failed" as const } : item)));
      setDrafts((d) =>
        patchDraft(d, boundId, {
          text: payload.body,
          files: payload.files,
          reply: replyPreview,
          cursor: payload.body.length,
        }),
      );
      writeStoredComposerText(draftUserId, boundId, payload.body);
      return;
    }

    updateOutgoing(boundId, (items) => {
      const target = items.find((item) => item.id === id);
      if (target) {
        for (const file of target.attachments) {
          if (file.href.startsWith("blob:")) URL.revokeObjectURL(file.href);
        }
      }
      return items.filter((item) => item.id !== id);
    });
    setPayloadsByLocalId((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const retry = async (messageId: string) => {
    const payload = payloadsByLocalId[messageId];
    if (!payload || busy) return;
    const boundId = payload.conversationId;
    updateOutgoing(boundId, (items) => items.map((item) => (item.id === messageId ? { ...item, delivery: "sending" as const } : item)));
    setBusyDelta(boundId, 1);
    let res: Act;
    try {
      res = await onSend({
        body: payload.body,
        replyToId: payload.replyToId,
        files: payload.files,
        clientId: payload.clientId,
      });
    } catch {
      res = { ok: false, error: "Message could not be sent. Check your connection and retry." };
    }
    setBusyDelta(boundId, -1);
    if (!res.ok) {
      toast.error(res.error);
      updateOutgoing(boundId, (items) => items.map((item) => (item.id === messageId ? { ...item, delivery: "failed" as const } : item)));
      return;
    }
    updateOutgoing(boundId, (items) => {
      const target = items.find((item) => item.id === messageId);
      if (target) {
        for (const file of target.attachments) {
          if (file.href.startsWith("blob:")) URL.revokeObjectURL(file.href);
        }
      }
      return items.filter((item) => item.id !== messageId);
    });
    setPayloadsByLocalId((prev) => {
      const next = { ...prev };
      delete next[messageId];
      return next;
    });
  };

  const pinned = messages.filter((m) => m.pinned);

  const jumpToLatest = () => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    nearBottomRef.current = true;
    setNewBelow(false);
  };

  return (
    <div className={cn("relative flex flex-col gap-3", fill && "min-h-0 flex-1")}>
      <ol
        ref={listRef}
        className={cn("flex flex-col gap-1 overflow-x-hidden text-left", fill ? "min-h-0 flex-1 overflow-y-auto px-3 py-3" : "min-h-72 px-1")}
        aria-label="Messages"
        onScroll={() => {
          const list = listRef.current;
          if (!list) return;
          nearBottomRef.current = isNearBottom(list);
          if (nearBottomRef.current) setNewBelow(false);
        }}
      >
        {fill && shown.length ? <li className="mt-auto" aria-hidden /> : null}
        {hasEarlier && onLoadEarlier ? (
          <li className="flex justify-center py-1">
            <button
              type="button"
              disabled={loadingEarlier || busy}
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-60"
              onClick={async () => {
                const list = listRef.current;
                const boundId = conversationId;
                if (list) historyAnchor.current = { height: list.scrollHeight, top: list.scrollTop };
                pendingScrollReason.current = "history";
                setLoadingEarlierById((prev) => ({ ...prev, [boundId]: true }));
                try {
                  await onLoadEarlier();
                } finally {
                  setLoadingEarlierById((prev) => ({ ...prev, [boundId]: false }));
                }
              }}
            >
              {loadingEarlier ? "Loading…" : "Load earlier messages"}
            </button>
          </li>
        ) : null}
        {pinned.length ? (
          <li className="rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs">
            <p className="flex items-center gap-1.5 font-medium"><Pin className="size-3.5" aria-hidden /> Pinned</p>
            {pinned.map((item) => (
              <p key={item.id} className="truncate text-muted-foreground">{item.body.trim() || item.attachments[0]?.fileName || "Attachment"}</p>
            ))}
          </li>
        ) : null}
        {shown.length === 0 ? (
          <li className={cn("text-center text-sm text-muted-foreground", fill ? "flex flex-1 flex-col items-center justify-center px-6" : "rounded-lg bg-surface-subtle px-4 py-8")}>
            <span className="font-medium text-foreground">No messages yet</span>
            <span className="mt-1 block">Say hello to start the conversation.</span>
          </li>
        ) : null}
        {shown.map((m, index) => {
          const prev = shown[index - 1];
          const showDay = !m.id.startsWith("local-") && (!prev || dayLabel(prev.at) !== dayLabel(m.at));
          const right = m.side === "right";
          const groupedWithPrev = !!prev && !showDay && prev.senderName === m.senderName && prev.side === m.side;
          return (
            <li key={m.id} className={cn(groupedWithPrev ? "mt-0.5" : "mt-3 first:mt-0")}>
              {showDay ? (
                <p className="mb-3 text-center text-[11px] font-medium text-muted-foreground">{dayLabel(m.at)}</p>
              ) : null}
              <div className={cn("group flex w-full items-start gap-2", right && "flex-row-reverse")}>
                <div className={cn("shrink-0", fill ? "w-8" : "w-10")}>
                  {groupedWithPrev ? null : <Avatar name={m.senderName} src={m.avatarUrl} className={fill ? "size-8 text-[11px]" : "size-10 text-xs"} />}
                </div>
                <div className={cn("flex min-w-0 flex-1 flex-col", right && "items-end")}>
                  {!groupedWithPrev ? (
                    <p className={cn("mb-1 flex items-center gap-2 text-sm font-medium text-foreground", right && "flex-row-reverse")}>
                      <span className="truncate">{m.senderName}</span>
                      {m.badge ? <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">{m.badge}</span> : null}
                    </p>
                  ) : null}
                  {m.unsent ? (
                    <p className="text-sm text-muted-foreground italic">{m.own ? "You unsent a message" : `${m.senderName} unsent a message`}</p>
                  ) : editing?.messageId === m.id ? (
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void (async () => {
                          const boundId = conversationId;
                          const body = editing.draft;
                          setBusyDelta(boundId, 1);
                          let ok = false;
                          try {
                            ok = fail(await onEdit(m.id, body));
                          } catch {
                            toast.error("Could not save the edit.");
                          }
                          setBusyDelta(boundId, -1);
                          if (ok) setEditingById((prev) => ({ ...prev, [boundId]: undefined }));
                        })();
                      }}
                    >
                      <label className="sr-only" htmlFor={`${uid}-edit`}>Edit message</label>
                      <textarea
                        id={`${uid}-edit`}
                        value={editing.draft}
                        maxLength={MAX_MESSAGE_CHARS}
                        onChange={(e) =>
                          setEditingById((prev) => ({
                            ...prev,
                            [conversationId]: { messageId: m.id, draft: e.target.value },
                          }))
                        }
                        className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
                        rows={2}
                      />
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" size="sm" onClick={() => setEditingById((prev) => ({ ...prev, [conversationId]: undefined }))}>Cancel</Button>
                        <Button type="submit" size="sm" disabled={busy || !editing.draft.trim()}>Save</Button>
                      </div>
                    </form>
                  ) : (
                    <div className={cn("flex w-full", right ? "justify-end" : "justify-start")}>
                    <div className="relative flex max-w-[min(28rem,100%)] items-end gap-1.5">
                    <div
                      className={cn(
                        "w-fit min-w-0 max-w-full px-3.5 py-2 text-left text-sm leading-relaxed",
                        right ? "rounded-3xl rounded-br-md bg-navy text-navy-foreground" : "rounded-3xl rounded-bl-md bg-neutral-bg text-foreground",
                        m.delivery === "failed" && "opacity-80 ring-1 ring-danger-fg/40",
                      )}
                      onClick={() => setRevealed((current) => (current === m.id ? null : m.id))}
                    >
                      {m.forwarded ? <p className={cn("mb-1 text-[11px] font-medium", right ? "text-primary-foreground/80" : "text-muted-foreground")}>Forwarded</p> : null}
                      {m.replyTo ? (
                        <p className={cn("mb-1 border-l-2 pl-2 text-xs", right ? "border-primary-foreground/50 text-primary-foreground/80" : "border-border-strong text-muted-foreground")}>
                          <span className="font-medium">{m.replyTo.senderName}</span> {m.replyTo.body}
                        </p>
                      ) : null}
                      {m.attachments.map((file) =>
                        file.kind === "image" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img key={file.id} src={file.href} alt={file.fileName} className="mb-1 max-h-48 rounded-lg object-cover" />
                        ) : (
                          <a key={file.id} href={file.href} className={cn("mb-1 block text-xs font-medium underline", right ? "text-primary-foreground" : "text-primary")}>{file.fileName}</a>
                        ),
                      )}
                      {m.body ? <p className="whitespace-pre-line text-left">{m.body}</p> : null}
                    </div>
                    {m.unsent || m.delivery === "failed" ? null : (
                      <div className={cn("flex shrink-0 flex-col", right ? "items-end" : "items-start")}>
                        {m.unreadBy ? (
                          <span className="text-[13px] font-semibold leading-none text-warning-fg" aria-label={`${m.unreadBy} haven't read this`}>
                            {m.unreadBy}
                          </span>
                        ) : null}
                        <time dateTime={m.at} className="text-[11px] leading-tight text-muted-foreground">
                          {m.delivery === "sending" ? "Sending…" : sentClock(m.at)}
                        </time>
                        {m.editedAt && m.delivery !== "sending" ? <span className="text-[10px] text-muted-foreground">Edited</span> : null}
                      </div>
                    )}
                    {m.delivery === "sending" ? null : m.delivery === "failed" ? (
                      <Button type="button" variant="ghost" size="sm" className="shrink-0" disabled={busy} onClick={() => void retry(m.id)}>
                        <RotateCcw className="size-3.5" aria-hidden /> Retry
                      </Button>
                    ) : (
                      <div
                        className={cn(
                          "absolute top-1/2 z-10 flex -translate-y-1/2 items-center rounded-full border border-border bg-surface px-0.5 shadow-sm transition-opacity",
                          "pointer-events-none opacity-0",
                          "group-focus-within:pointer-events-auto group-focus-within:opacity-100",
                          "group-hover:pointer-events-auto group-hover:opacity-100",
                          "group-has-[[data-state=open]]:pointer-events-auto group-has-[[data-state=open]]:opacity-100",
                          right ? "right-full mr-1.5" : "left-full ml-1.5",
                          revealed === m.id && "pointer-events-auto opacity-100",
                        )}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label="Message options"><MoreHorizontal /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align={right ? "end" : "start"}>
                            {m.own ? (
                              <DropdownMenuItem onSelect={() => setEditingById((prev) => ({ ...prev, [conversationId]: { messageId: m.id, draft: m.body } }))}>
                                <Pencil /> Edit
                              </DropdownMenuItem>
                            ) : null}
                            {m.own ? (
                              <DropdownMenuItem onSelect={() => setUnsendId(m.id)}>Unsend</DropdownMenuItem>
                            ) : null}
                            <DropdownMenuItem
                              onSelect={() => {
                                if (!forwardTargets.length) {
                                  toast.message("No other chats to forward to.");
                                  return;
                                }
                                setForwardingId(m.id);
                              }}
                            >
                              <Forward /> Forward
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void onPin(m.id).then(fail)}>
                              <Pin /> {m.pinned ? "Unpin" : "Pin"}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Reply to ${m.own ? "yourself" : m.senderName}`}
                          onClick={() =>
                            setDrafts((d) =>
                              patchDraft(d, conversationId, {
                                reply: { id: m.id, senderName: m.own ? "yourself" : m.senderName, body: m.body.trim() || m.attachments[0]?.fileName || "Attachment" },
                              }),
                            )
                          }
                        >
                          <Reply />
                        </Button>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label="React"><Smile /></Button>
                          </PopoverTrigger>
                          <PopoverContent className="flex w-auto gap-1 p-1" align={right ? "end" : "start"}>
                            {REACTION_EMOJIS.map((emoji) => (
                              <button key={emoji} type="button" className="rounded-md px-2 py-1 text-xl hover:bg-neutral-bg" aria-label={emoji === "👍" ? "Thumbs up" : "Heart"} onClick={() => void onReact(m.id, emoji).then(fail)}>
                                {emoji}
                              </button>
                            ))}
                          </PopoverContent>
                        </Popover>
                      </div>
                    )}
                    </div>
                    </div>
                  )}
                  {m.reactions.length ? (
                    <div className={cn("mt-1 flex gap-1", right && "justify-end")}>
                      {m.reactions.map((reaction) => (
                        <button key={reaction.emoji} type="button" disabled={busy} onClick={() => void onReact(m.id, reaction.emoji).then(fail)} className={cn("rounded-full border px-1.5 py-0.5 text-xs", reaction.mine ? "border-primary bg-primary-soft" : "border-border bg-surface")}>
                          {reaction.emoji} {reaction.count}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {m.delivery === "failed" ? (
                    <p className="mt-1 px-1 text-[11px] text-muted-foreground">Not sent</p>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
        <li ref={endRef} aria-hidden />
      </ol>

      {newBelow ? (
        <div className="pointer-events-none absolute right-3 bottom-28 z-10 flex justify-end md:bottom-32">
          <button
            type="button"
            className="pointer-events-auto rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium shadow-md hover:bg-surface-subtle"
            onClick={jumpToLatest}
          >
            New messages
          </button>
        </div>
      ) : null}

      {forwardingId ? (
        <div className="rounded-lg border border-border bg-surface-subtle px-3 py-2">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Forward to</p>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Cancel forward" onClick={() => setForwardingId(null)}><X /></Button>
          </div>
          <ul className="space-y-1">
            {forwardTargets.map((target) => (
              <li key={target.id}>
                <button
                  type="button"
                  className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface"
                  onClick={() => {
                    const messageId = forwardingId;
                    const boundId = conversationId;
                    setForwardingId(null);
                    void (async () => {
                      setBusyDelta(boundId, 1);
                      try {
                        const ok = fail(await onForward(messageId, target.id));
                        if (ok) toast.success(`Forwarded to ${target.label}`);
                      } catch {
                        toast.error("Could not forward that message.");
                      }
                      setBusyDelta(boundId, -1);
                    })();
                  }}
                >
                  {target.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form
        className={cn(fill ? "shrink-0 border-t border-border bg-surface px-3 pt-2" : "mt-2 rounded-3xl bg-surface-subtle")}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {draft.reply ? (
          <div className="flex items-start justify-between gap-2 border-b border-border px-3 py-2 text-xs">
            <p className="min-w-0 truncate text-muted-foreground">Replying to <span className="font-medium text-foreground">{draft.reply.senderName}</span> · {draft.reply.body}</p>
            <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground" aria-label="Cancel reply" onClick={() => setDrafts((d) => patchDraft(d, conversationId, { reply: null }))}><X className="size-3.5" /></button>
          </div>
        ) : null}
        {draft.files.length ? (
          <ul className="flex flex-wrap gap-1.5 px-3 pt-2">
            {draft.files.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs">
                <span className="max-w-40 truncate">{file.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() =>
                    setDrafts((d) =>
                      patchDraft(d, conversationId, {
                        files: draftForConversation(d, conversationId).files.filter((_, i) => i !== index),
                      }),
                    )
                  }
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <label htmlFor={`${uid}-body`} className="sr-only">Message</label>
        <textarea
          ref={composerRef}
          id={`${uid}-body`}
          rows={1}
          maxLength={MAX_MESSAGE_CHARS}
          value={draft.text}
          placeholder="Message"
          className={cn(
            "max-h-32 min-h-10 w-full resize-none overflow-y-auto px-3.5 pt-2.5 text-sm outline-none placeholder:text-muted-foreground",
            fill ? "rounded-2xl bg-neutral-bg" : "bg-transparent",
          )}
          onChange={(e) => {
            const text = e.target.value;
            const cursor = e.target.selectionStart ?? text.length;
            setDrafts((d) => patchDraft(d, conversationId, { text, cursor }));
            growTextarea(e.target);
          }}
          onSelect={(e) => {
            const cursor = e.currentTarget.selectionStart ?? 0;
            setDrafts((d) => patchDraft(d, conversationId, { cursor }));
          }}
          onKeyDown={(e) => {
            if (shouldSendOnEnter(e)) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
          <input id={`${uid}-photo`} type="file" accept={PROFILE_PHOTO_ACCEPT} multiple className="sr-only" onChange={(e) => { void addFiles(e.target.files, "image"); e.target.value = ""; }} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Add a photo" onClick={() => document.getElementById(`${uid}-photo`)?.click()}><ImageIcon /></Button>
          <input id={`${uid}-file`} type="file" accept={FILE_ACCEPT} multiple className="sr-only" onChange={(e) => { void addFiles(e.target.files, "file"); e.target.value = ""; }} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Add a file" onClick={() => document.getElementById(`${uid}-file`)?.click()}><Paperclip /></Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Add an emoji"><SmilePlus /></Button>
            </PopoverTrigger>
            <PopoverContent className="flex w-auto gap-1 p-1" align="start">
              {COMPOSER_EMOJIS.map((item) => (
                <button key={item.label} type="button" className="rounded-md px-2 py-1 text-xl hover:bg-neutral-bg" aria-label={item.label} onClick={() => insertEmoji(item.emoji)}>
                  {item.emoji}
                </button>
              ))}
            </PopoverContent>
          </Popover>
          <Button type="submit" size="sm" className="ml-auto rounded-full" disabled={busy || (!draft.text.trim() && draft.files.length === 0)}>
            {busy ? "Sending…" : "Send"}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={!!unsendId}
        onOpenChange={(open) => { if (!open) setUnsendId(null); }}
        title="Unsend this message?"
        description="It will be removed for everyone in this chat."
        confirmLabel="Unsend"
        destructive
        onConfirm={() => {
          const id = unsendId;
          setUnsendId(null);
          if (id) void onUnsend(id).then(fail);
        }}
      />
    </div>
  );
}
