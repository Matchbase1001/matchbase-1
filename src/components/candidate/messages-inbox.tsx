"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Briefcase, Star } from "lucide-react";
import { toast } from "sonner";
import { toggleConversationStarred } from "@/server/actions/chat";
import type { InboxFilter } from "@/lib/chat/inbox";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

export interface InboxChat {
  id: string;
  /** Primary label: company name for candidates, candidate name for employers. */
  title: string;
  /** Profile photo where one exists (employer view: the candidate's photo). */
  avatarUrl?: string;
  /** Secondary line: job title. */
  subtitle: string;
  href: string;
  preview: string;
  updatedLabel: string;
  unread: boolean;
  starred: boolean;
  hasMessages: boolean;
  lastSenderName?: string;
}

const TABS: { id: InboxFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "starred", label: "Starred" },
  { id: "read", label: "Read" },
];

function matchesFilter(c: InboxChat, filter: InboxFilter): boolean {
  switch (filter) {
    case "unread":
      return c.unread;
    case "starred":
      return c.starred;
    case "read":
      return !c.unread && c.hasMessages;
    default:
      return true;
  }
}

export function MessagesInbox({
  chats,
  heading = "Chats",
  emptyMessage = "No chats yet.",
}: {
  chats: InboxChat[];
  heading?: string;
  emptyMessage?: string;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [pending, start] = useTransition();

  const counts = useMemo(
    () => ({
      all: chats.length,
      unread: chats.filter((c) => c.unread).length,
      starred: chats.filter((c) => c.starred).length,
      read: chats.filter((c) => !c.unread && c.hasMessages).length,
    }),
    [chats],
  );

  const visible = useMemo(() => chats.filter((c) => matchesFilter(c, filter)), [chats, filter]);

  const star = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    start(async () => {
      const res = await toggleConversationStarred(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <section className="space-y-3" aria-labelledby="chats-h" data-testid="messages-inbox">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="chats-h" className="text-base font-semibold">
          {heading}
        </h2>
        <p className="text-xs text-muted-foreground">{chats.length ? `${chats.length} conversation${chats.length === 1 ? "" : "s"}` : null}</p>
      </div>

      <nav aria-label="Filter messages" className="flex flex-wrap gap-1 border-b border-border pb-2">
        {TABS.map((t) => {
          const active = filter === t.id;
          const n = counts[t.id];
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
                active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
              )}
            >
              {t.label}
              <span className={cn("ml-1.5 tabular-nums", active ? "text-primary-foreground/80" : "text-muted-foreground")}>{n}</span>
            </button>
          );
        })}
      </nav>

      {chats.length === 0 ? (
        <p className="rounded-lg bg-surface-subtle p-4 text-sm text-muted-foreground">{emptyMessage}</p>
      ) : visible.length === 0 ? (
        <p className="rounded-lg bg-surface-subtle p-4 text-sm text-muted-foreground">
          {filter === "unread" ? "No unread messages." : filter === "starred" ? "No starred chats yet. Tap the star on a chat to save it here." : filter === "read" ? "No read chats yet." : "Nothing here."}
        </p>
      ) : (
        <ul
          className="max-h-[min(28rem,55vh)] divide-y divide-border overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface scroll-smooth"
          data-testid="chat-list"
        >
          {visible.map((c) => (
            <li key={c.id}>
              <Link
                href={c.href}
                data-unread={c.unread || undefined}
                className={cn(
                  "flex gap-3 px-4 py-3 transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                  c.unread && "border-l-4 border-l-primary bg-primary-soft/40",
                )}
              >
                <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", c.unread ? "bg-primary" : "bg-transparent")} aria-hidden />
                <Avatar name={c.title} src={c.avatarUrl} className="mt-0.5 size-9" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className={cn("flex items-center gap-1.5 truncate text-sm", c.unread ? "font-semibold text-foreground" : "font-medium")}>
                        {c.title}
                        {c.unread ? (
                          <Badge tone="primary" className="ml-1">
                            Unread
                          </Badge>
                        ) : null}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
                        <Briefcase className="size-3.5 shrink-0" aria-hidden />
                        {c.subtitle}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-xs text-muted-foreground whitespace-nowrap">{c.updatedLabel}</span>
                      <button
                        type="button"
                        aria-label={c.starred ? "Remove star" : "Star conversation"}
                        aria-pressed={c.starred}
                        disabled={pending}
                        onClick={(e) => star(e, c.id)}
                        className={cn(
                          "rounded-md p-1 transition-colors hover:bg-surface",
                          c.starred ? "text-warning-fg" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Star className={cn("size-4", c.starred && "fill-current")} />
                      </button>
                    </span>
                  </span>
                  <span className={cn("mt-1 line-clamp-2 text-sm", c.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                    {c.lastSenderName && !c.preview.startsWith(c.lastSenderName) ? (
                      <>
                        <span className="text-foreground/80">{c.lastSenderName}: </span>
                        {c.preview}
                      </>
                    ) : (
                      c.preview
                    )}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
