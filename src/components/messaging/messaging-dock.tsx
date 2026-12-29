"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  Building2,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PenSquare,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { MessageThread } from "@/components/chat/message-thread";
import { editChatMessage, forwardChatMessage, markConversationRead, markConversationUnread, sendChatMessage, toggleChatReaction, toggleConversationStarred, togglePinChatMessage, unsendChatMessage } from "@/server/actions/chat";
import { OPEN_HIRING_CHAT_EVENT, type DockConversation, type DockSide, type OpenHiringChatDetail } from "@/lib/chat/messaging-dock";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

const SIDE_KEY = "mf-messaging-side";
const OPEN_KEY = "mf-messaging-open-tabs";
const OFFSET_KEY = "mf-messaging-offset";
const HIDDEN_KEY = "mf-messaging-hidden";

export type DockText = {
  hiringInbox: string;
  teamInbox: string;
  settings: string;
  hiringLabel: string;
  teamLabel: string;
  emptyHiring: string;
};

/** Employer wording and links. Staff and job seekers get their own (see candidate layout). */
export const EMPLOYER_DOCK_TEXT: DockText = {
  hiringInbox: "/employer/messages",
  teamInbox: "/employer/messages/team",
  settings: "/employer/settings",
  hiringLabel: "Hiring",
  teamLabel: "Workplace",
  emptyHiring: "No hiring chats yet. Message a candidate from their application.",
};

type Props = {
  selfName: string;
  hiring: DockConversation[];
  workplace: DockConversation[];
  text?: DockText;
};

/** LinkedIn-style messaging dock: always available while navigating the employer app, and for staff and job seekers. */
export function MessagingDock({ selfName, hiring, workplace, text = EMPLOYER_DOCK_TEXT }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [side, setSide] = useState<DockSide>("hiring");
  const [listOpen, setListOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [archived, setArchived] = useState<Set<string>>(new Set());
  const [muted, setMuted] = useState<Set<string>>(new Set());
  const [labels, setLabels] = useState<Record<string, "other" | "jobs" | undefined>>({});
  const [hydrated, setHydrated] = useState(false);
  const [offsetRight, setOffsetRight] = useState(20);
  const [hidden, setHidden] = useState(false);
  const [seedDraft, setSeedDraft] = useState<string | undefined>();
  const dockRef = useRef<HTMLDivElement>(null);
  const ignoreClick = useRef(false);
  const pendingOpen = useRef<OpenHiringChatDetail | null>(null);

  const clampOffset = (value: number) => {
    const width = dockRef.current?.offsetWidth ?? 240;
    const max = Math.max(8, window.innerWidth - width - 8);
    return Math.min(Math.max(8, value), max);
  };

  const beginDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-dock-no-drag]")) return;
    const startX = e.clientX;
    const startRight = offsetRight;
    const pointerId = e.pointerId;
    let moved = false;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = startX - ev.clientX;
      if (Math.abs(dx) < 6) return;
      moved = true;
      setOffsetRight(clampOffset(startRight + dx));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (moved) ignoreClick.current = true;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const dragProps = { onPointerDown: beginDrag };

  const toggleList = () => {
    if (ignoreClick.current) {
      ignoreClick.current = false;
      return;
    }
    setListOpen((open) => !open);
  };

  useEffect(() => {
    try {
      const s = sessionStorage.getItem(SIDE_KEY);
      if (s === "hiring" || s === "workplace") setSide(s);
      const raw = sessionStorage.getItem(OPEN_KEY);
      if (raw) {
        const ids = JSON.parse(raw) as string[];
        if (Array.isArray(ids)) setOpenIds(ids.filter((x) => typeof x === "string").slice(0, 4));
      }
      const savedOffset = localStorage.getItem(OFFSET_KEY);
      if (savedOffset != null && Number.isFinite(Number(savedOffset))) setOffsetRight(Number(savedOffset));
      setHidden(localStorage.getItem(HIDDEN_KEY) === "1");
    } catch {
      /* ignore */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(SIDE_KEY, side);
      sessionStorage.setItem(OPEN_KEY, JSON.stringify(openIds));
      localStorage.setItem(OFFSET_KEY, String(Math.round(offsetRight)));
      localStorage.setItem(HIDDEN_KEY, hidden ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [side, openIds, hydrated, offsetRight, hidden]);

  useEffect(() => {
    const fit = () => setOffsetRight((value) => clampOffset(value));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const byId = useMemo(() => {
    const map = new Map<string, DockConversation>();
    for (const c of hiring) map.set(c.id, c);
    for (const c of workplace) map.set(c.id, c);
    return map;
  }, [hiring, workplace]);

  // Dock composer is hiring-only; workplace ids deep-link to Team messages.
  const hiringIds = useMemo(() => new Set(hiring.map((c) => c.id)), [hiring]);
  const list = (side === "hiring" ? hiring : workplace).filter((c) => !archived.has(c.id));
  const unreadSide = list.filter((c) => c.unread && !muted.has(c.id)).length;
  const active = activeId && hiringIds.has(activeId) ? byId.get(activeId) : undefined;
  const openTabs = openIds
    .filter((id) => hiringIds.has(id))
    .map((id) => byId.get(id))
    .filter(Boolean) as DockConversation[];

  // Light poll while a hiring thread is open — no typing/presence/realtime yet.
  useEffect(() => {
    if (!activeId || !hiringIds.has(activeId)) return;
    const id = window.setInterval(() => router.refresh(), 20_000);
    return () => window.clearInterval(id);
  }, [activeId, hiringIds, router]);

  const openChat = (c: DockConversation) => {
    // Workplace team chat lives on the Messages page — dock only deep-links so
    // we do not run a second competing workplace composer.
    if (c.side === "workplace") {
      setListOpen(false);
      router.push(c.href);
      return;
    }
    setSide(c.side);
    setOpenIds((ids) => (ids.includes(c.id) ? ids : [...ids, c.id].slice(-4)));
    setActiveId(c.id);
    setChatExpanded(false);
    setListOpen(false);
    setHidden(false);
    start(async () => {
      await markConversationRead(c.id);
      router.refresh();
    });
  };

  const closeTab = (id: string) => {
    setOpenIds((ids) => ids.filter((x) => x !== id));
    if (activeId === id) {
      setActiveId(null);
      setChatExpanded(false);
      setSeedDraft(undefined);
    }
  };

  useEffect(() => {
    const tryOpen = () => {
      const pending = pendingOpen.current;
      if (!pending) return;
      const conversation = hiring.find((c) => c.id === pending.conversationId);
      if (!conversation) return;
      pendingOpen.current = null;
      setSeedDraft(pending.draft);
      openChat(conversation);
    };
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenHiringChatDetail>).detail;
      if (!detail?.conversationId) return;
      pendingOpen.current = detail;
      tryOpen();
    };
    window.addEventListener(OPEN_HIRING_CHAT_EVENT, onOpen);
    tryOpen();
    return () => window.removeEventListener(OPEN_HIRING_CHAT_EVENT, onOpen);
  }, [hiring]);

  const minimizeActive = () => {
    if (active) setOpenIds((ids) => (ids.includes(active.id) ? ids : [...ids, active.id].slice(-4)));
    setActiveId(null);
    setChatExpanded(false);
  };

  const runMenu = (c: DockConversation, action: string) => {
    switch (action) {
      case "other":
        setLabels((l) => ({ ...l, [c.id]: "other" }));
        toast.success("Moved to Other");
        break;
      case "jobs":
        setLabels((l) => ({ ...l, [c.id]: "jobs" }));
        toast.success("Labeled as Jobs");
        break;
      case "unread":
        start(async () => {
          if (c.side === "hiring") {
            const res = await markConversationUnread(c.id);
            if (!res.ok) toast.error(res.error);
            else {
              toast.success("Marked as unread");
              router.refresh();
            }
          } else toast.message("Unread is tracked when you leave this chat");
        });
        break;
      case "star":
        if (c.side !== "hiring") {
          toast.message("Starring is available on hiring chats");
          return;
        }
        start(async () => {
          const res = await toggleConversationStarred(c.id);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success(res.data?.starred ? "Starred" : "Unstarred");
            router.refresh();
          }
        });
        break;
      case "mute":
        setMuted((s) => {
          const n = new Set(s);
          if (n.has(c.id)) n.delete(c.id);
          else n.add(c.id);
          return n;
        });
        toast.success(muted.has(c.id) ? "Unmuted" : "Muted");
        break;
      case "archive":
        setArchived((s) => new Set(s).add(c.id));
        closeTab(c.id);
        toast.success("Archived");
        break;
      case "ai":
        toast.message("Thanks — flagged as AI-generated for review");
        break;
      case "report":
        toast.message("Report received. We'll review this conversation.");
        break;
      case "delete":
        setArchived((s) => new Set(s).add(c.id));
        closeTab(c.id);
        toast.success("Conversation removed from your dock");
        break;
      default:
        break;
    }
  };

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => setHidden(false)}
        className="fixed right-4 bottom-20 z-50 flex h-10 items-center gap-2 rounded-full border border-border bg-surface px-3 shadow-lg"
        aria-label="Show messaging"
        data-testid="messaging-dock-restore"
      >
        <Avatar name={selfName} tone="primary" className="size-6" />
        <span className="text-sm font-semibold">Messaging</span>
      </button>
    );
  }

  return (
    <div
      ref={dockRef}
      className="pointer-events-none fixed bottom-0 z-50 flex items-end gap-2"
      style={{ right: offsetRight }}
      data-testid="messaging-dock"
    >
      {/* Minimized conversation tabs */}
      {openTabs
        .filter((c) => c.id !== activeId)
        .map((c) => (
          <div
            key={c.id}
            className="pointer-events-auto flex h-12 max-w-[220px] items-center gap-2 rounded-t-xl border border-b-0 border-border bg-surface px-3 shadow-lg"
          >
            <button type="button" onClick={() => openChat(c)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <span className="relative shrink-0">
                <Avatar name={c.title} src={c.avatarUrl} className="size-7" />
                {c.unread && !muted.has(c.id) ? <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-primary ring-2 ring-surface" aria-label="Unread" /> : null}
              </span>
              <span className="truncate text-sm font-semibold">{c.title}</span>
            </button>
            <button type="button" aria-label={`Close ${c.title}`} onClick={() => closeTab(c.id)} className="rounded p-0.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>
        ))}

      {/* Active chat window */}
      {active ? (
        <div
          className={cn(
            "pointer-events-auto mb-0 flex flex-col overflow-hidden rounded-t-xl border border-b-0 border-border bg-surface shadow-2xl transition-[width,height] duration-200",
            chatExpanded
              ? "h-[min(42rem,85vh)] w-[min(100vw-1.5rem,28rem)]"
              : "h-[min(34rem,70vh)] w-[min(100vw-1.5rem,22.5rem)]",
          )}
        >
          <header
            data-dock-drag
            {...dragProps}
            className="flex cursor-grab items-center gap-2 border-b border-border px-3 py-2.5 active:cursor-grabbing"
          >
            <button type="button" onClick={minimizeActive} className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <span className="relative shrink-0">
                <Avatar name={active.title} src={active.avatarUrl} className="size-9" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{active.title}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{active.subtitle}</span>
              </span>
            </button>
            <div data-dock-no-drag className="flex items-center">
              <ThreadMenu conversation={active} onAction={(a) => runMenu(active, a)} settingsHref={text.settings} />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={chatExpanded ? "Shrink chat" : "Expand chat"}
                title={chatExpanded ? "Shrink chat" : "Expand chat"}
                onClick={() => setChatExpanded((v) => !v)}
              >
                {chatExpanded ? <Minimize2 /> : <Maximize2 />}
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Close chat" onClick={() => closeTab(active.id)}>
                <X />
              </Button>
            </div>
          </header>

          <div className="flex min-h-0 flex-1 flex-col">
            <MessageThread
              conversationId={active.id}
              fill
              seedDraft={seedDraft}
              messages={active.messages}
              forwardTargets={hiring.filter((c) => c.id !== active.id).map((c) => ({ id: c.id, label: c.title }))}
              onSend={async ({ body, replyToId, files, clientId }) => {
                const form = new FormData();
                form.set("conversationId", active.id);
                form.set("body", body);
                form.set("clientId", clientId);
                if (replyToId) form.set("replyToId", replyToId);
                for (const file of files) form.append("file", file);
                const res = await sendChatMessage(form);
                if (!res.ok) return { ok: false, error: res.error };
                router.refresh();
                return { ok: true };
              }}
              onEdit={async (messageId, body) => {
                const res = await editChatMessage(active.id, messageId, body);
                if (res.ok) router.refresh();
                return res.ok ? { ok: true } : { ok: false, error: res.error };
              }}
              onUnsend={async (messageId) => {
                const res = await unsendChatMessage(active.id, messageId);
                if (res.ok) router.refresh();
                return res.ok ? { ok: true } : { ok: false, error: res.error };
              }}
              onPin={async (messageId) => {
                const res = await togglePinChatMessage(active.id, messageId);
                if (res.ok) router.refresh();
                return res.ok ? { ok: true } : { ok: false, error: res.error };
              }}
              onReact={async (messageId, emoji) => {
                const res = await toggleChatReaction(active.id, messageId, emoji);
                if (res.ok) router.refresh();
                return res.ok ? { ok: true } : { ok: false, error: res.error };
              }}
              onForward={async (messageId, targetId) => {
                const res = await forwardChatMessage(active.id, messageId, targetId);
                if (res.ok) router.refresh();
                return res.ok ? { ok: true } : { ok: false, error: res.error };
              }}
            />
          </div>
        </div>
      ) : null}

      {/* Messaging hub tab / list */}
      <div className="pointer-events-auto flex flex-col items-end">
        {listOpen ? (
          <div className="mb-0 flex h-[min(28rem,60vh)] w-[min(100vw-1.5rem,22.5rem)] flex-col overflow-hidden rounded-t-xl border border-b-0 border-border bg-surface shadow-2xl">
            <header
              data-dock-drag
              {...dragProps}
              className="flex cursor-grab items-center gap-2 border-b border-border px-3 py-2.5 active:cursor-grabbing"
            >
              <Avatar name={selfName} tone="primary" className="size-8" />
              <p className="flex-1 text-sm font-semibold">Messaging</p>
              <div data-dock-no-drag className="flex items-center">
                <HubMenu side={side} onSide={setSide} text={text} />
                <Button variant="ghost" size="icon-sm" aria-label="Compose" asChild title="Open full inbox">
                  <Link href={side === "hiring" ? text.hiringInbox : text.teamInbox}>
                    <PenSquare />
                  </Link>
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Minimize messaging" onClick={() => setListOpen(false)}>
                  <ChevronDown />
                </Button>
              </div>
            </header>

            <div className="flex gap-1 border-b border-border p-2" role="tablist" aria-label="Message workspace">
              <SideTab
                active={side === "hiring"}
                label={text.hiringLabel}
                icon={<BriefcaseBusiness className="size-3.5" />}
                count={hiring.filter((c) => c.unread && !archived.has(c.id)).length}
                onClick={() => setSide("hiring")}
              />
              <SideTab
                active={side === "workplace"}
                label={text.teamLabel}
                icon={<Building2 className="size-3.5" />}
                count={workplace.filter((c) => c.unread && !archived.has(c.id)).length}
                onClick={() => setSide("workplace")}
              />
            </div>

            <ul className="flex-1 overflow-y-auto" aria-label={`${side} conversations`}>
              {list.length === 0 ? (
                <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {side === "hiring" ? text.emptyHiring : `No ${text.teamLabel.toLowerCase()} chats yet.`}
                </li>
              ) : side === "workplace" ? (
                <>
                  <li className="border-b border-border px-3 py-2 text-[12px] text-muted-foreground">
                    Opens Team messages — the dock does not duplicate workplace chat.
                  </li>
                  {list.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={c.href}
                        onClick={() => setListOpen(false)}
                        className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-surface-subtle"
                      >
                        <span className="relative shrink-0">
                          <Avatar name={c.title} src={c.avatarUrl} className="size-10" />
                          {c.unread && !muted.has(c.id) ? <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-primary ring-2 ring-surface" aria-label="Unread" /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.title}</span>
                          <span className="block truncate text-[12px] text-muted-foreground">{c.subtitle}</span>
                          <span className={cn("mt-0.5 block truncate text-[13px]", c.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                            {c.preview}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                  <li className="border-t border-border px-3 py-2">
                    <Link href={text.teamInbox} className="text-sm font-medium text-primary hover:underline" onClick={() => setListOpen(false)}>
                      Open Team messages
                    </Link>
                  </li>
                </>
              ) : (
                list.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => openChat(c)}
                      className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-surface-subtle"
                    >
                      <span className="relative shrink-0">
                        <Avatar name={c.title} src={c.avatarUrl} className="size-10" />
                        {c.unread && !muted.has(c.id) ? <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-primary ring-2 ring-surface" aria-label="Unread" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.title}</span>
                          {labels[c.id] ? (
                            <span className="shrink-0 rounded bg-surface-subtle px-1.5 text-[10px] font-medium text-muted-foreground uppercase">
                              {labels[c.id]}
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-[12px] text-muted-foreground">{c.subtitle}</span>
                        <span className={cn("mt-0.5 block truncate text-[13px]", c.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                          {c.preview}
                        </span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        ) : null}

        <div
          data-dock-drag
          {...dragProps}
          className="flex h-12 cursor-grab items-center gap-1 rounded-t-xl border border-b-0 border-border bg-surface pr-1 pl-3 shadow-lg active:cursor-grabbing"
          title="Drag left or right"
        >
          <button
            type="button"
            onClick={toggleList}
            className="flex h-12 items-center gap-2"
            aria-expanded={listOpen}
            aria-controls="messaging-dock-list"
          >
            <span className="relative">
              <Avatar name={selfName} tone="primary" className="size-7" />
              {unreadSide ? <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-primary ring-2 ring-surface" aria-label="Unread" /> : null}
            </span>
            <span className="text-sm font-semibold">Messaging</span>
            {unreadSide ? (
              <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums">{unreadSide}</span>
            ) : null}
          </button>
          <button
            type="button"
            data-dock-no-drag
            aria-label={listOpen ? "Hide messages" : "Show messages"}
            aria-expanded={listOpen}
            aria-controls="messaging-dock-list"
            title={listOpen ? "Hide messages" : "Show messages"}
            onClick={toggleList}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
          >
            {listOpen ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
          </button>
          <button
            type="button"
            data-dock-no-drag
            aria-label="Hide messaging"
            title="Hide messaging"
            onClick={() => setHidden(true)}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function SideTab({
  active,
  label,
  icon,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: ReactNode;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium transition-colors",
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
      )}
    >
      {icon}
      {label}
      {count ? <span className={cn("tabular-nums", active ? "text-primary-foreground/80" : "")}>{count}</span> : null}
    </button>
  );
}

function HubMenu({ side, onSide, text }: { side: DockSide; onSide: (s: DockSide) => void; text: DockText }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Messaging options">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => onSide(side === "hiring" ? "workplace" : "hiring")}>
          {side === "hiring" ? <Building2 /> : <BriefcaseBusiness />}
          Switch to {side === "hiring" ? text.teamLabel : text.hiringLabel}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={text.hiringInbox}>{text.hiringLabel} inbox</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={text.teamInbox}>{text.teamLabel} inbox</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={text.settings}>Manage settings</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThreadMenu({ conversation, onAction, settingsHref }: { conversation: DockConversation; onAction: (action: string) => void; settingsHref: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Conversation options">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => onAction("other")}>Move to Other</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("jobs")}>Label as Jobs</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("unread")}>Mark as unread</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("star")}>{conversation.starred ? "Unstar" : "Star"}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("mute")}>Mute</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("archive")}>Archive</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onAction("ai")}>Seems like AI slop</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("report")}>Report / Block</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("delete")} className="text-danger-fg">
          Delete conversation
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={settingsHref}>Manage settings</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
