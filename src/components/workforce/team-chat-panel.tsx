"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, PenSquare, Search, X } from "lucide-react";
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
  openTeamDirect,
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
  kind: "direct" | "workplace";
  title: string;
  unread: number;
  messages: ThreadMessage[];
  hasEarlier?: boolean;
}

export interface TeamPersonProp { orgId: string; orgName: string; userId: string; name: string; role: string }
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
}: {
  conversations: TeamConvoProp[];
  people: TeamPersonProp[];
  workplaces: TeamWorkplaceProp[];
  defaultOpen?: string;
  preferOpenUserId?: string;
  currentUserId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [openIdState, setOpenId] = useState(defaultOpen ?? "");
  // Prefer the latest deep-link default without syncing via an effect.
  const openId = defaultOpen && defaultOpen !== openIdState ? defaultOpen : openIdState;
  const [query, setQuery] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeQuery, setComposeQuery] = useState("");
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
  const filteredConvos = useMemo(
    () => (q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations),
    [conversations, q],
  );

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

  const startDirect = (p: TeamPersonProp) =>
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

  const listPane = (
    <div className={cn("flex min-h-0 flex-col gap-2", threadOpen && "hidden md:flex")}>
      <div className="flex items-center gap-2">
        <label className="relative block min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats"
            className="h-9 pl-8 text-sm"
            aria-label="Search conversations"
          />
        </label>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="shrink-0 gap-1.5"
          onClick={() => {
            setComposeOpen(true);
            setComposeQuery("");
          }}
        >
          <PenSquare className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">New message</span>
          <span className="sm:hidden">New</span>
        </Button>
      </div>
      <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border" aria-label="Conversations">
          {filteredConvos.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => openConvo(c.id)}
                aria-current={openId === c.id ? "true" : undefined}
                className={cn(
                  "flex w-full items-center gap-2 px-2.5 py-2 text-left text-sm",
                  openId === c.id ? "bg-surface-subtle font-medium" : "hover:bg-surface-subtle/70",
                )}
              >
                <Avatar name={c.title} className="size-7 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                {c.unread ? (
                  <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">
                    {c.unread}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
          {!filteredConvos.length ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {q ? "No matching conversations." : "No team conversations yet. Tap New message to start one."}
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );

  const threadPane = (
    <div
      className={cn(
        "flex min-h-0 flex-col rounded-lg border border-border bg-surface",
        threadOpen
          ? // Mobile: sit above the candidate bottom bar + home indicator so the composer stays reachable.
            "fixed inset-x-0 top-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 rounded-none border-0 bg-surface md:static md:inset-auto md:z-auto md:min-h-[32rem] md:rounded-lg md:border"
          : "hidden min-h-[32rem] md:flex",
      )}
    >
      {open ? (
        <>
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-sm text-muted-foreground hover:bg-surface-subtle hover:text-foreground md:hidden"
              onClick={backToList}
              aria-label="Back to conversations"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </button>
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{open.title}</p>
          </div>
          <div className="flex min-h-0 flex-1 flex-col p-3">
            <MessageThread
              conversationId={open.id}
              fill
              messages={openMessages}
              hasEarlier={openHasEarlier}
              onLoadEarlier={loadEarlier}
              draftUserId={currentUserId}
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
        <p className="p-3 text-sm text-muted-foreground">Choose a conversation, or start a New message.</p>
      )}
    </div>
  );

  return (
    <div className="grid gap-3 md:grid-cols-[240px_1fr] md:gap-4" data-testid="team-chat-panel">
      {listPane}
      {threadPane}

      {composeOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="team-compose-title">
          <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-xl border border-border bg-surface shadow-xl sm:rounded-xl">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              <h2 id="team-compose-title" className="min-w-0 flex-1 text-sm font-semibold">New message</h2>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={() => setComposeOpen(false)}>
                <X />
              </Button>
            </div>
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
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
              <div>
                <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">People</p>
                <ul className="space-y-1" aria-label="People directory">
                  {composePeople.map((p) => (
                    <li key={`${p.orgId}:${p.userId}`}>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => startDirect(p)}
                        className="flex w-full items-center gap-2 rounded-md border border-border px-2 py-1.5 text-left text-sm hover:bg-surface-subtle"
                      >
                        <Avatar name={p.name} className="size-7 text-[10px]" />
                        <span className="min-w-0 truncate">
                          {p.name}{" "}
                          <span className="text-muted-foreground">
                            · {p.role} · {p.orgName}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                  {!composePeople.length ? (
                    <li className="px-1 py-1 text-sm text-muted-foreground">{cq ? "No matching people." : "No people in your workplaces yet."}</li>
                  ) : null}
                </ul>
              </div>
              {workplaces.length || composeWorkplaces.length ? (
                <div>
                  <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Workplace rooms</p>
                  <ul className="space-y-1" aria-label="Workplace rooms">
                    {composeWorkplaces.map((w) => (
                      <li key={`${w.orgId}:${w.workplaceId}`}>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => startWorkplace(w)}
                          className="w-full rounded-md border border-border px-2 py-1.5 text-left text-sm hover:bg-surface-subtle"
                        >
                          {w.label} <span className="text-muted-foreground">· {w.orgName}</span>
                        </button>
                      </li>
                    ))}
                    {cq && !composeWorkplaces.length ? (
                      <li className="px-1 py-1 text-sm text-muted-foreground">No matching workplaces.</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
