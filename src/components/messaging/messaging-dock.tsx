"use client";

import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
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
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { markConversationRead, markConversationUnread, sendChatMessage, toggleConversationStarred } from "@/server/actions/chat";
import { markTeamRead, sendTeamMessage } from "@/server/actions/team-chat";
import type { DockConversation, DockSide } from "@/lib/chat/messaging-dock";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { Textarea } from "@/components/ui/form-controls";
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

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

type Props = {
  selfName: string;
  hiring: DockConversation[];
  workplace: DockConversation[];
};

/** LinkedIn-style messaging dock: always available while navigating the employer app. */
export function MessagingDock({ selfName, hiring, workplace }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [side, setSide] = useState<DockSide>("hiring");
  const [listOpen, setListOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [archived, setArchived] = useState<Set<string>>(new Set());
  const [muted, setMuted] = useState<Set<string>>(new Set());
  const [labels, setLabels] = useState<Record<string, "other" | "jobs" | undefined>>({});
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const s = sessionStorage.getItem(SIDE_KEY);
      if (s === "hiring" || s === "workplace") setSide(s);
      const raw = sessionStorage.getItem(OPEN_KEY);
      if (raw) {
        const ids = JSON.parse(raw) as string[];
        if (Array.isArray(ids)) setOpenIds(ids.filter((x) => typeof x === "string").slice(0, 4));
      }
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
    } catch {
      /* ignore */
    }
  }, [side, openIds, hydrated]);

  const byId = useMemo(() => {
    const map = new Map<string, DockConversation>();
    for (const c of hiring) map.set(c.id, c);
    for (const c of workplace) map.set(c.id, c);
    return map;
  }, [hiring, workplace]);

  const list = (side === "hiring" ? hiring : workplace).filter((c) => !archived.has(c.id));
  const unreadSide = list.filter((c) => c.unread && !muted.has(c.id)).length;
  const active = activeId ? byId.get(activeId) : undefined;
  const openTabs = openIds.map((id) => byId.get(id)).filter(Boolean) as DockConversation[];

  const openChat = (c: DockConversation) => {
    setSide(c.side);
    setOpenIds((ids) => (ids.includes(c.id) ? ids : [...ids, c.id].slice(-4)));
    setActiveId(c.id);
    setChatExpanded(false);
    setListOpen(false);
    setDraft("");
    start(async () => {
      if (c.side === "hiring") await markConversationRead(c.id);
      else await markTeamRead(c.id);
      router.refresh();
    });
  };

  const closeTab = (id: string) => {
    setOpenIds((ids) => ids.filter((x) => x !== id));
    if (activeId === id) {
      setActiveId(null);
      setChatExpanded(false);
    }
  };

  const minimizeActive = () => {
    if (active) setOpenIds((ids) => (ids.includes(active.id) ? ids : [...ids, active.id].slice(-4)));
    setActiveId(null);
    setChatExpanded(false);
  };

  const send = () => {
    if (!active || !draft.trim()) return;
    const body = draft;
    const id = active.id;
    const sideNow = active.side;
    setDraft("");
    start(async () => {
      if (sideNow === "hiring") {
        const res = await sendChatMessage(id, body);
        if (!res.ok) {
          toast.error(res.error);
          setDraft(body);
          return;
        }
      } else {
        const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const res = await sendTeamMessage(id, body, clientId);
        if (!res.ok) {
          toast.error(res.error);
          setDraft(body);
          return;
        }
      }
      router.refresh();
    });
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

  return (
    <div className="pointer-events-none fixed right-3 bottom-0 z-50 flex items-end gap-2 sm:right-5" data-testid="messaging-dock">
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
                {c.unread ? <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-positive-fg ring-2 ring-surface" /> : null}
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
          <header className="flex items-center gap-2 border-b border-border px-3 py-2.5">
            <button type="button" onClick={minimizeActive} className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <span className="relative shrink-0">
                <Avatar name={active.title} src={active.avatarUrl} className="size-9" />
                <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-positive-fg ring-2 ring-surface" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{active.title}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{active.subtitle}</span>
              </span>
            </button>
            <ThreadMenu conversation={active} onAction={(a) => runMenu(active, a)} />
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
          </header>

          <div className="flex flex-col items-center gap-1 border-b border-border px-4 py-4 text-center">
            <Avatar name={active.title} src={active.avatarUrl} className="size-16 text-base" />
            <p className="text-sm font-semibold">{active.title}</p>
            <p className="text-[12px] text-muted-foreground">{active.subtitle}</p>
          </div>

          <ol className="flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-label="Messages">
            {active.messages.length === 0 ? (
              <li className="py-6 text-center text-sm text-muted-foreground">No messages yet. Say hello.</li>
            ) : (
              active.messages.map((m, i) => {
                const prev = active.messages[i - 1];
                const showDay = !prev || dayLabel(prev.at) !== dayLabel(m.at);
                return (
                  <li key={m.id} className="space-y-2">
                    {showDay ? (
                      <p className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                        <span className="h-px flex-1 bg-border" />
                        {dayLabel(m.at)}
                        <span className="h-px flex-1 bg-border" />
                      </p>
                    ) : null}
                    <div className="flex items-start gap-2">
                      <span className="relative shrink-0">
                        <Avatar
                          name={m.senderName}
                          src={m.avatarUrl}
                          tone={m.mine ? "primary" : "neutral"}
                          className="size-8 ring-1 ring-border"
                        />
                        {m.mine && active.side === "hiring" ? (
                          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-primary px-1 text-[8px] font-bold tracking-wide text-primary-foreground">
                            HIRE
                          </span>
                        ) : null}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="mb-0.5 flex flex-wrap items-baseline gap-2 text-[12px]">
                          <span className="font-semibold">{m.mine ? selfName : m.senderName}</span>
                          <span className="text-muted-foreground">{clock(m.at)}</span>
                        </p>
                        <p className="whitespace-pre-line text-sm leading-snug">{m.body}</p>
                      </div>
                    </div>
                  </li>
                );
              })
            )}
          </ol>

          <form
            className="border-t border-border p-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <Textarea
              rows={2}
              maxLength={2000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a message…"
              className="min-h-14 resize-none border-0 bg-surface-subtle shadow-none focus-visible:ring-0"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (draft.trim()) send();
                }
              }}
            />
            <div className="mt-1 flex items-center justify-end gap-2 px-1">
              <Button type="submit" size="sm" disabled={pending || !draft.trim()}>
                <Send /> Send
              </Button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Messaging hub tab / list */}
      <div className="pointer-events-auto flex flex-col items-end">
        {listOpen ? (
          <div className="mb-0 flex h-[min(28rem,60vh)] w-[min(100vw-1.5rem,22.5rem)] flex-col overflow-hidden rounded-t-xl border border-b-0 border-border bg-surface shadow-2xl">
            <header className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              <Avatar name={selfName} tone="primary" className="size-8" />
              <p className="flex-1 text-sm font-semibold">Messaging</p>
              <HubMenu side={side} onSide={setSide} />
              <Button variant="ghost" size="icon-sm" aria-label="Compose" asChild title="Open full inbox">
                <Link href={side === "hiring" ? "/employer/messages" : "/employer/messages/team"}>
                  <PenSquare />
                </Link>
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Minimize messaging" onClick={() => setListOpen(false)}>
                <ChevronDown />
              </Button>
            </header>

            <div className="flex gap-1 border-b border-border p-2" role="tablist" aria-label="Message workspace">
              <SideTab
                active={side === "hiring"}
                label="Hiring"
                icon={<BriefcaseBusiness className="size-3.5" />}
                count={hiring.filter((c) => c.unread && !archived.has(c.id)).length}
                onClick={() => setSide("hiring")}
              />
              <SideTab
                active={side === "workplace"}
                label="Workplace"
                icon={<Building2 className="size-3.5" />}
                count={workplace.filter((c) => c.unread && !archived.has(c.id)).length}
                onClick={() => setSide("workplace")}
              />
            </div>

            <ul className="flex-1 overflow-y-auto" aria-label={`${side} conversations`}>
              {list.length === 0 ? (
                <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {side === "hiring" ? "No hiring chats yet. Message a candidate from their application." : "No workplace chats yet."}
                </li>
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
                        {c.unread ? <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-positive-fg ring-2 ring-surface" /> : null}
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

        <button
          type="button"
          onClick={() => setListOpen((o) => !o)}
          className="flex h-12 items-center gap-2 rounded-t-xl border border-b-0 border-border bg-surface px-3 shadow-lg"
          aria-expanded={listOpen}
          aria-controls="messaging-dock-list"
        >
          <span className="relative">
            <Avatar name={selfName} tone="primary" className="size-7" />
            {unreadSide ? <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-positive-fg ring-2 ring-surface" /> : null}
          </span>
          <span className="text-sm font-semibold">Messaging</span>
          {unreadSide ? (
            <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums">{unreadSide}</span>
          ) : null}
          <span className="ml-1 flex items-center gap-0.5 text-muted-foreground">
            <MoreHorizontal className="size-4 opacity-0 sm:opacity-100" aria-hidden />
            {listOpen ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
          </span>
        </button>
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

function HubMenu({ side, onSide }: { side: DockSide; onSide: (s: DockSide) => void }) {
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
          Switch to {side === "hiring" ? "Workplace" : "Hiring"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/employer/messages">Hiring inbox</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/employer/messages/team">Workplace inbox</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/employer/settings">Manage settings</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThreadMenu({ conversation, onAction }: { conversation: DockConversation; onAction: (action: string) => void }) {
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
          <Link href="/employer/settings">Manage settings</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
