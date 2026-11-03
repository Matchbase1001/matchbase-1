"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import { toast } from "sonner";
import { MessageThread } from "@/components/chat/message-thread";
import { Avatar } from "@/components/ui/misc";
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

/** Team tab: employment-authorised workplace messaging. In-app only — no real-time, push or SMS is claimed. */
export function TeamChatPanel({
  conversations,
  people,
  workplaces,
  defaultOpen,
  preferOpenUserId,
}: {
  conversations: TeamConvoProp[];
  people: TeamPersonProp[];
  workplaces: TeamWorkplaceProp[];
  defaultOpen?: string;
  preferOpenUserId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [openId, setOpenId] = useState(defaultOpen ?? "");
  const [query, setQuery] = useState("");
  const [extraById, setExtraById] = useState<Record<string, ThreadMessage[]>>({});
  const [hasEarlierById, setHasEarlierById] = useState<Record<string, boolean>>({});
  const [loadingEarlier, setLoadingEarlier] = useState(false);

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
    if (defaultOpen) setOpenId(defaultOpen);
  }, [defaultOpen]);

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

  const q = query.trim().toLowerCase();
  const filteredConvos = useMemo(
    () => (q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations),
    [conversations, q],
  );
  const filteredPeople = useMemo(
    () =>
      q
        ? people.filter(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              p.role.toLowerCase().includes(q) ||
              p.orgName.toLowerCase().includes(q),
          )
        : people,
    [people, q],
  );
  const filteredWorkplaces = useMemo(
    () =>
      q
        ? workplaces.filter((w) => w.label.toLowerCase().includes(q) || w.orgName.toLowerCase().includes(q))
        : workplaces,
    [workplaces, q],
  );

  const openConvo = (id: string) => {
    setOpenId(id);
    start(async () => {
      await markTeamRead(id);
      await markMessageNotificationsRead(id);
      router.refresh();
    });
  };
  const startDirect = (p: TeamPersonProp) =>
    start(async () => {
      const res = await openTeamDirect(p.orgId, p.userId);
      if (res.ok && res.data) {
        setOpenId(res.data.conversationId);
        await markMessageNotificationsRead(res.data.conversationId);
        router.refresh();
      } else toast.error(res.ok ? "Could not open chat." : res.error);
    });
  const startWorkplace = (w: TeamWorkplaceProp) =>
    start(async () => {
      const res = await openTeamWorkplace(w.orgId, w.workplaceId, w.label);
      if (res.ok && res.data) {
        setOpenId(res.data.conversationId);
        await markMessageNotificationsRead(res.data.conversationId);
        router.refresh();
      } else toast.error(res.ok ? "Could not open room." : res.error);
    });

  const loadEarlier = async () => {
    if (!open || !openHasEarlier || loadingEarlier) return { ok: true } as const;
    const oldest = openMessages[0];
    if (!oldest) return { ok: true } as const;
    setLoadingEarlier(true);
    const res = await loadEarlierTeamMessages(open.id, oldest.id);
    setLoadingEarlier(false);
    if (!res.ok || !res.data) {
      toast.error(res.ok ? "Could not load earlier messages." : res.error);
      return { ok: false, error: res.ok ? "Could not load earlier messages." : res.error } as const;
    }
    const { messages: earlier, hasEarlier } = res.data;
    setExtraById((prev) => {
      const existing = prev[open.id] ?? [];
      const ids = new Set(existing.map((m) => m.id));
      const prepend = earlier.filter((m) => !ids.has(m.id));
      return { ...prev, [open.id]: [...prepend, ...existing] };
    });
    setHasEarlierById((prev) => ({ ...prev, [open.id]: hasEarlier }));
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
      <label className="relative block">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people or chats"
          className="h-9 pl-8 text-sm"
          aria-label="Search conversations and directory"
        />
      </label>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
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
              {q ? "No matching conversations." : "No team conversations yet."}
            </li>
          ) : null}
        </ul>
        {filteredPeople.length || (!q && people.length === 0) ? (
          <div>
            <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Directory</p>
            <ul className="max-h-56 space-y-1 overflow-y-auto" aria-label="People directory">
              {filteredPeople.map((p) => (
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
              {q && !filteredPeople.length ? (
                <li className="px-1 py-1 text-sm text-muted-foreground">No matching people.</li>
              ) : null}
            </ul>
          </div>
        ) : null}
        {filteredWorkplaces.length ? (
          <div>
            <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Workplace rooms</p>
            <ul className="space-y-1" aria-label="Workplace rooms">
              {filteredWorkplaces.map((w) => (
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
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );

  const threadPane = (
    <div
      className={cn(
        "flex min-h-0 flex-col rounded-lg border border-border bg-surface",
        threadOpen
          ? "fixed inset-0 z-40 rounded-none border-0 md:static md:z-auto md:min-h-[32rem] md:rounded-lg md:border"
          : "hidden min-h-[32rem] md:flex",
      )}
    >
      {open ? (
        <>
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-sm text-muted-foreground hover:bg-surface-subtle hover:text-foreground md:hidden"
              onClick={() => setOpenId("")}
              aria-label="Back to conversations"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </button>
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{open.title}</p>
          </div>
          <div className="flex min-h-0 flex-1 flex-col p-3">
            <MessageThread
              fill
              messages={openMessages}
              hasEarlier={openHasEarlier}
              onLoadEarlier={loadEarlier}
              forwardTargets={conversations.filter((c) => c.id !== open.id).map((c) => ({ id: c.id, label: c.title }))}
              onSend={async ({ body, replyToId, files, clientId }) => {
                const form = new FormData();
                form.set("conversationId", open.id);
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
        <p className="p-3 text-sm text-muted-foreground">Choose a person or workplace to start.</p>
      )}
    </div>
  );

  return (
    <div className="grid gap-3 md:grid-cols-[240px_1fr] md:gap-4" data-testid="team-chat-panel">
      {listPane}
      {threadPane}
    </div>
  );
}
