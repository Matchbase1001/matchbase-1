"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, MessageCircle, PenSquare, Search, Users, X } from "lucide-react";
import { toast } from "sonner";
import { MessageThread } from "@/components/chat/message-thread";
import { Avatar } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import type { ThreadMessage } from "@/lib/chat/message";
import { cn } from "@/lib/utils";
import {
  editTeamMessage,
  forwardTeamMessage,
  loadEarlierTeamMessages,
  markTeamRead,
  addTeamGroupMembers,
  openTeamDirect,
  openTeamGroup,
  openTeamWorkplace,
  sendTeamComposer,
  togglePinTeamMessage,
  toggleTeamReaction,
  unsendTeamMessage,
} from "@/server/actions/team-chat";
import { markMessageNotificationsRead } from "@/server/actions/notifications";

export interface TeamConvoProp {
  id: string;
  orgId: string;
  kind: "direct" | "workplace" | "group";
  title: string;
  subtitle: string;
  memberUserIds: string[];
  avatarUrl?: string;
  preview: string;
  previewOwn?: boolean;
  updatedAt: string;
  unread: number;
  messages: ThreadMessage[];
  hasEarlier?: boolean;
}

type InboxFilter = "all" | "unread" | "direct" | "groups" | "rooms";

function chatStamp(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  if (now.getTime() - date.getTime() < 7 * 86400000) return date.toLocaleDateString("en-AU", { weekday: "short" });
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

export interface TeamPersonProp {
  orgId: string;
  orgName: string;
  userId: string;
  name: string;
  role: string;
  /** False when this person has no login yet. The chat can still be opened. */
  hasLogin?: boolean;
  reachable?: boolean;
  photoUrl?: string;
}
export interface TeamWorkplaceProp { orgId: string; orgName: string; workplaceId: string; label: string }

const POLL_MS = 20_000;

/**
 * Team tab: employment-authorised workplace messaging.
 * In-app only — no typing, presence, push, or SMS. Open threads refresh on
 * actions and a light poll while visible; live subscriptions are not wired yet.
 */
export function TeamChatPanel({
  conversations,
  people,
  workplaces,
  defaultOpen,
  preferOpenUserId,
  currentUserId,
  layout = "embedded",
}: {
  conversations: TeamConvoProp[];
  people: TeamPersonProp[];
  workplaces: TeamWorkplaceProp[];
  defaultOpen?: string;
  preferOpenUserId?: string;
  currentUserId?: string;
  layout?: "page" | "embedded";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [openIdState, setOpenId] = useState(defaultOpen ?? "");
  // Prefer the latest deep-link default without syncing via an effect.
  const openId = defaultOpen && defaultOpen !== openIdState ? defaultOpen : openIdState;
  const [query, setQuery] = useState("");
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeQuery, setComposeQuery] = useState("");
  const [groupMode, setGroupMode] = useState(false);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addIds, setAddIds] = useState<string[]>([]);
  const [extraById, setExtraById] = useState<Record<string, ThreadMessage[]>>({});
  const [hasEarlierById, setHasEarlierById] = useState<Record<string, boolean>>({});
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const savedListScroll = useRef(0);

  const open = conversations.find((c) => c.id === openId);
  const openMessages = useMemo(() => {
    if (!open) return [];
    const earlier = extraById[open.id] ?? [];
    const seen = new Set(earlier.map((m) => m.id));
    return [...earlier, ...open.messages.filter((m) => !seen.has(m.id))];
  }, [open, extraById]);
  const openHasEarlier = open ? (hasEarlierById[open.id] ?? open.hasEarlier ?? false) : false;

  const finish = async (res: { ok: true; data?: unknown } | { ok: false; error: string }) => {
    if (res.ok) router.refresh();
    return res.ok ? ({ ok: true } as const) : ({ ok: false, error: res.error } as const);
  };

  useEffect(() => {
    if (!preferOpenUserId || openId) return;
    const peer = people.find((p) => p.userId === preferOpenUserId);
    if (!peer) return;
    start(async () => {
      const res = await openTeamDirect(peer.orgId, peer.userId);
      if (res.ok && res.data) {
        setOpenId(res.data.conversationId);
        await markTeamRead(res.data.conversationId);
        await markMessageNotificationsRead(res.data.conversationId);
        router.refresh();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once from deep link
  }, [preferOpenUserId]);

  // Light poll while a thread is open — no realtime channel yet.
  useEffect(() => {
    if (!openId) return;
    const id = window.setInterval(() => router.refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [openId, router]);

  const q = query.trim().toLowerCase();
  const directory = useMemo(() => {
    if (!q) return people;
    return people.filter((p) => p.name.toLowerCase().includes(q) || p.role.toLowerCase().includes(q));
  }, [people, q]);
  const filteredConvos = useMemo(() => {
    return conversations.filter((c) => {
      if (inboxFilter === "unread" && c.unread < 1) return false;
      if (inboxFilter === "direct" && c.kind !== "direct") return false;
      if (inboxFilter === "groups" && c.kind !== "group") return false;
      if (inboxFilter === "rooms" && c.kind !== "workplace") return false;
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q);
    });
  }, [conversations, q, inboxFilter]);

  const cq = composeQuery.trim().toLowerCase();
  const composePeople = useMemo(
    () =>
      cq
        ? people.filter(
            (p) =>
              p.name.toLowerCase().includes(cq) ||
              p.role.toLowerCase().includes(cq) ||
              p.orgName.toLowerCase().includes(cq),
          )
        : people,
    [people, cq],
  );
  const composeWorkplaces = useMemo(
    () =>
      cq
        ? workplaces.filter((w) => w.label.toLowerCase().includes(cq) || w.orgName.toLowerCase().includes(cq))
        : workplaces,
    [workplaces, cq],
  );

  const openConvo = (id: string) => {
    if (listScrollRef.current) savedListScroll.current = listScrollRef.current.scrollTop;
    setOpenId(id);
    start(async () => {
      await markTeamRead(id);
      await markMessageNotificationsRead(id);
      router.refresh();
    });
  };

  const backToList = () => {
    setOpenId("");
    requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedListScroll.current;
    });
  };

  const startDirect = (p: TeamPersonProp) => {
    if (!p.userId) return;
    start(async () => {
      const res = await openTeamDirect(p.orgId, p.userId);
      if (res.ok && res.data) {
        setComposeOpen(false);
        setComposeQuery("");
        setOpenId(res.data.conversationId);
        await markMessageNotificationsRead(res.data.conversationId);
        router.refresh();
      } else toast.error(res.ok ? "Could not open chat." : res.error);
    });
  };

  const startWorkplace = (w: TeamWorkplaceProp) =>
    start(async () => {
      const res = await openTeamWorkplace(w.orgId, w.workplaceId, w.label);
      if (res.ok && res.data) {
        setComposeOpen(false);
        setComposeQuery("");
        setOpenId(res.data.conversationId);
        await markMessageNotificationsRead(res.data.conversationId);
        router.refresh();
      } else toast.error(res.ok ? "Could not open room." : res.error);
    });

  const loadEarlier = async () => {
    if (!open || !openHasEarlier || loadingEarlier) return { ok: true } as const;
    const boundId = open.id;
    const oldest = openMessages[0];
    if (!oldest) return { ok: true } as const;
    setLoadingEarlier(true);
    const res = await loadEarlierTeamMessages(boundId, oldest.id);
    setLoadingEarlier(false);
    if (!res.ok || !res.data) {
      toast.error(res.ok ? "Could not load earlier messages." : res.error);
      return { ok: false, error: res.ok ? "Could not load earlier messages." : res.error } as const;
    }
    const { messages: earlier, hasEarlier } = res.data;
    setExtraById((prev) => {
      const existing = prev[boundId] ?? [];
      const ids = new Set(existing.map((m) => m.id));
      const prepend = earlier.filter((m) => !ids.has(m.id));
      return { ...prev, [boundId]: [...prepend, ...existing] };
    });
    setHasEarlierById((prev) => ({ ...prev, [boundId]: hasEarlier }));
    return { ok: true } as const;
  };

  if (!conversations.length && !people.length && !workplaces.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Team chat appears when you have an active employment. Hiring chats stay separate and are not workplace access.
      </p>
    );
  }

  const threadOpen = !!open;

  const openCompose = () => {
    setComposeOpen(true);
    setComposeQuery("");
    setGroupMode(false);
    setGroupIds([]);
    setGroupName("");
  };

  const toggleGroup = (key: string) => {
    setGroupIds((current) => (current.includes(key) ? current.filter((id) => id !== key) : [...current, key]));
  };

  const startGroup = () => {
    const picked = people.filter((p) => p.userId && groupIds.includes(`${p.orgId}:${p.userId}`));
    const orgId = picked[0]?.orgId;
    if (!orgId || picked.some((p) => p.orgId !== orgId)) {
      toast.error("A group stays inside one team.");
      return;
    }
    start(async () => {
      const res = await openTeamGroup({ orgId, memberUserIds: picked.map((p) => p.userId), title: groupName });
      if (res.ok && res.data) {
        setComposeOpen(false);
        setGroupMode(false);
        setGroupIds([]);
        setGroupName("");
        setOpenId(res.data.conversationId);
        await markMessageNotificationsRead(res.data.conversationId);
        router.refresh();
      } else toast.error(res.ok ? "Could not start the group." : res.error);
    });
  };

  const listPane = (
    <div className={cn("flex min-h-0 flex-col border-border md:border-r", threadOpen && "hidden md:flex")}>
      <div className="flex items-center gap-2 px-4 pt-4 pb-2">
        <h1 className="min-w-0 flex-1 text-[22px] font-semibold tracking-tight">Messages</h1>
        <Button type="button" size="icon-sm" variant="secondary" className="shrink-0 rounded-full" aria-label="New message" onClick={openCompose}>
          <PenSquare className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="px-4 pb-2">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages"
            className="h-10 rounded-full border-transparent bg-surface-subtle pl-9 text-sm"
            aria-label="Search conversations"
          />
        </label>
      </div>
      <div className="flex gap-1.5 overflow-x-auto px-4 pb-3" aria-label="Filter conversations">
        {(
          [
            ["all", "All"],
            ["unread", "Unread"],
            ["direct", "Direct"],
            ["groups", "Groups"],
            ["rooms", "Rooms"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setInboxFilter(id)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-[13px] font-medium",
              inboxFilter === id ? "bg-foreground text-background" : "bg-surface-subtle text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto pb-16">
        {filteredConvos.length ? (
          <ul aria-label="Conversations">
            {filteredConvos.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => openConvo(c.id)}
                  aria-current={openId === c.id ? "true" : undefined}
                  aria-label={c.unread ? `${c.title}, ${c.unread} unread` : c.title}
                  className={cn(
                    "flex w-full items-center gap-3 px-4 py-2.5 text-left",
                    openId === c.id ? "bg-surface-subtle" : "hover:bg-surface-subtle/70",
                  )}
                >
                  {c.kind === "workplace" || c.kind === "group" ? (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-foreground">
                      <Users className="size-5" aria-hidden />
                    </span>
                  ) : (
                    <Avatar name={c.title} src={c.avatarUrl} className="size-12 text-sm" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-[15px]", c.unread ? "font-semibold" : "font-medium")}>{c.title}</span>
                      <span className={cn("shrink-0 text-[12px]", c.unread ? "font-semibold text-primary" : "text-muted-foreground")}>{chatStamp(c.updatedAt)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={cn("truncate text-[13px]", c.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                        {c.previewOwn && c.preview !== "No messages yet" ? `You: ${c.preview}` : c.preview}
                      </span>
                      {c.unread ? (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                          {c.unread > 9 ? "9+" : c.unread}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            {q || inboxFilter !== "all" ? "No conversations match." : "No conversations yet. Start one with someone on the team."}
          </p>
        )}
        {inboxFilter === "all" && directory.length ? (
          <div className="pt-2">
            <p className="px-4 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">People</p>
            <ul aria-label="People you can message">
              {directory.map((p, index) => (
                <li key={`${p.orgId}:${p.userId || p.name}:${index}`}>
                  <button
                    type="button"
                    disabled={pending || !p.userId}
                    onClick={() => startDirect(p)}
                    className="flex w-full items-center gap-3 px-4 py-2 text-left enabled:hover:bg-surface-subtle disabled:cursor-default"
                  >
                    <Avatar name={p.name} src={p.photoUrl} className="size-11 text-sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium">{p.name}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">
                        {p.hasLogin === false ? `${p.role} · No login yet` : p.role}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );

  const threadPane = (
    <div
      className={cn(
        "flex min-h-0 flex-col",
        threadOpen
          ? // Mobile: sit above the candidate bottom bar + home indicator so the composer stays reachable.
            "fixed inset-x-0 top-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 bg-surface md:static md:inset-auto md:z-auto"
          : "hidden md:flex",
      )}
    >
      {open ? (
        <>
          <div className="flex items-center gap-3 border-b border-border px-3 py-3 md:px-5">
            <button
              type="button"
              className="inline-flex size-9 items-center justify-center rounded-full text-foreground hover:bg-surface-subtle md:hidden"
              onClick={backToList}
              aria-label="Back to conversations"
            >
              <ArrowLeft className="size-5" aria-hidden />
            </button>
            {open.kind === "workplace" || open.kind === "group" ? (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-subtle">
                <Users className="size-4" aria-hidden />
              </span>
            ) : (
              <Avatar name={open.title} src={open.avatarUrl} className="size-10 text-sm" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold">{open.title}</p>
              <p className="truncate text-[12px] text-muted-foreground">{open.subtitle}</p>
            </div>
            {open.kind === "group" ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0 rounded-full"
                onClick={() => {
                  setAddIds([]);
                  setAddOpen(true);
                }}
              >
                Add
              </Button>
            ) : null}
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <MessageThread
              conversationId={open.id}
              fill
              messages={openMessages}
              hasEarlier={openHasEarlier}
              onLoadEarlier={loadEarlier}
              draftUserId={currentUserId}
              memberCount={open.memberUserIds.length}
              forwardTargets={conversations.filter((c) => c.id !== open.id).map((c) => ({ id: c.id, label: c.title }))}
              onSend={async ({ body, replyToId, files, clientId }) => {
                const conversationId = open.id;
                const form = new FormData();
                form.set("conversationId", conversationId);
                form.set("body", body);
                form.set("clientId", clientId);
                if (replyToId) form.set("replyToId", replyToId);
                for (const file of files) form.append("file", file);
                return finish(await sendTeamComposer(form));
              }}
              onEdit={async (messageId, body) => finish(await editTeamMessage(open.id, messageId, body))}
              onUnsend={async (messageId) => finish(await unsendTeamMessage(open.id, messageId))}
              onPin={async (messageId) => finish(await togglePinTeamMessage(open.id, messageId))}
              onReact={async (messageId, emoji) => finish(await toggleTeamReaction(open.id, messageId, emoji))}
              onForward={async (messageId, targetId) => finish(await forwardTeamMessage(open.id, messageId, targetId))}
            />
          </div>
        </>
      ) : (
        <div className="flex h-full flex-col items-center justify-center px-6 text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-surface-subtle">
            <MessageCircle className="size-7 text-foreground" aria-hidden />
          </span>
          <p className="mt-4 text-lg font-semibold">Your messages</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">Send a private message, start a group with your team, or open a workplace room.</p>
          <Button type="button" className="mt-5 rounded-full" onClick={openCompose}>New message</Button>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "grid overflow-hidden bg-surface",
        layout === "page" ? "h-full md:grid-cols-[340px_minmax(0,1fr)]" : "h-[min(42rem,calc(100dvh-11rem))] rounded-3xl border border-border md:grid-cols-[300px_minmax(0,1fr)]",
      )}
      data-testid="team-chat-panel"
    >
      {listPane}
      {threadPane}

      {composeOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="team-compose-title">
          <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-xl border border-border bg-surface shadow-xl sm:rounded-xl">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              {groupMode ? (
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Back" onClick={() => setGroupMode(false)}>
                  <ArrowLeft className="size-4" />
                </Button>
              ) : null}
              <h2 id="team-compose-title" className="min-w-0 flex-1 text-sm font-semibold">{groupMode ? "New group" : "New message"}</h2>
              {groupMode ? null : (
                <Button type="button" variant="secondary" size="sm" className="rounded-full" onClick={() => setGroupMode(true)}>
                  New group
                </Button>
              )}
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={() => setComposeOpen(false)}>
                <X />
              </Button>
            </div>
            {groupMode ? (
              <div className="border-b border-border px-3 py-2">
                <Input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name" aria-label="Group name" className="h-9 text-sm" maxLength={80} />
                <p className="mt-1 text-[12px] text-muted-foreground">Choose at least two teammates. Only people on your team can be added.</p>
              </div>
            ) : null}
            <div className="border-b border-border px-3 py-2">
              <label className="relative block">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  value={composeQuery}
                  onChange={(e) => setComposeQuery(e.target.value)}
                  placeholder="Search people or workplaces"
                  className="h-9 pl-8 text-sm"
                  aria-label="Search directory"
                  autoFocus
                />
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
              <p className="px-2 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">People</p>
              <ul aria-label="People directory">
                {composePeople.map((p, index) => (
                  <li key={`${p.orgId}:${p.userId || `${p.name}-${index}`}>`}>
                    <button
                      type="button"
                      disabled={pending || !p.userId}
                      onClick={() => (groupMode ? toggleGroup(`${p.orgId}:${p.userId}`) : startDirect(p))}
                      className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left enabled:hover:bg-surface-subtle disabled:cursor-default"
                    >
                      <Avatar name={p.name} src={p.photoUrl} className="size-11 text-sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{p.name}</span>
                        <span className="block truncate text-[13px] text-muted-foreground">
                          {p.hasLogin === false ? `${p.role} · No login yet` : `${p.role} · ${p.orgName}`}
                        </span>
                      </span>
                      {groupMode ? (
                        <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px]", groupIds.includes(`${p.orgId}:${p.userId}`) ? "border-foreground bg-foreground text-background" : "border-border")}>
                          {groupIds.includes(`${p.orgId}:${p.userId}`) ? "✓" : ""}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
                {!composePeople.length ? (
                  <li className="px-2 py-2 text-sm text-muted-foreground">{cq ? "No matching people." : "No people in your workplaces yet."}</li>
                ) : null}
              </ul>
              {!groupMode && (workplaces.length || composeWorkplaces.length) ? (
                <>
                  <p className="px-2 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Workplace rooms</p>
                  <ul aria-label="Workplace rooms">
                    {composeWorkplaces.map((w) => (
                      <li key={`${w.orgId}:${w.workplaceId}`}>
                        <button type="button" disabled={pending} onClick={() => startWorkplace(w)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-subtle">
                          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-subtle">
                            <Users className="size-4" aria-hidden />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[15px] font-medium">{w.label}</span>
                            <span className="block truncate text-[13px] text-muted-foreground">{w.orgName}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {cq && !composeWorkplaces.length ? (
                      <li className="px-2 py-2 text-sm text-muted-foreground">No matching workplaces.</li>
                    ) : null}
                  </ul>
                </>
              ) : null}
            </div>
            {groupMode ? (
              <div className="border-t border-border px-3 py-2.5">
                <Button type="button" className="w-full rounded-full" disabled={pending || groupIds.length < 2} onClick={startGroup}>
                  {pending ? "Starting…" : `Create group${groupIds.length ? ` · ${groupIds.length}` : ""}`}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {addOpen && open?.kind === "group" ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="team-add-title">
          <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-xl border border-border bg-surface shadow-xl sm:rounded-xl">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              <h2 id="team-add-title" className="min-w-0 flex-1 text-sm font-semibold">Add teammates</h2>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={() => setAddOpen(false)}>
                <X />
              </Button>
            </div>
            <p className="px-4 pt-3 text-[12px] text-muted-foreground">Only people on your team can be added. Someone without a login can read the chat once they sign in.</p>
            <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Teammates to add">
              {people.filter((p) => p.orgId === open.orgId && p.userId && !open.memberUserIds.includes(p.userId)).map((p) => (
                <li key={`${p.orgId}:${p.userId || p.name}`}>
                  <button
                    type="button"
                    disabled={!p.userId}
                    onClick={() => setAddIds((current) => (current.includes(p.userId) ? current.filter((id) => id !== p.userId) : [...current, p.userId]))}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left enabled:hover:bg-surface-subtle disabled:cursor-default"
                  >
                    <Avatar name={p.name} src={p.photoUrl} className="size-11 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{p.name}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">{p.hasLogin === false ? `${p.role} · No login yet` : p.role}</span>
                    </span>
                    {p.userId ? (
                      <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px]", addIds.includes(p.userId) ? "border-foreground bg-foreground text-background" : "border-border")}>
                        {addIds.includes(p.userId) ? "✓" : ""}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
            <div className="border-t border-border px-3 py-2.5">
              <Button
                type="button"
                className="w-full rounded-full"
                disabled={pending || addIds.length < 1}
                onClick={() => {
                  const conversationId = open.id;
                  start(async () => {
                    const res = await addTeamGroupMembers(conversationId, addIds);
                    if (res.ok) {
                      setAddOpen(false);
                      setAddIds([]);
                      router.refresh();
                    } else toast.error(res.error);
                  });
                }}
              >
                {pending ? "Adding…" : "Add to group"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
