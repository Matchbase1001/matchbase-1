"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MessageThread } from "@/components/chat/message-thread";
import { Avatar } from "@/components/ui/misc";
import type { ThreadMessage } from "@/lib/chat/message";
import { editTeamMessage, forwardTeamMessage, markTeamRead, openTeamDirect, openTeamWorkplace, sendTeamComposer, togglePinTeamMessage, toggleTeamReaction, unsendTeamMessage } from "@/server/actions/team-chat";
import { markMessageNotificationsRead } from "@/server/actions/notifications";

export interface TeamConvoProp {
  id: string;
  orgId: string;
  kind: "direct" | "workplace";
  title: string;
  unread: number;
  messages: ThreadMessage[];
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
  const [openId, setOpenId] = useState(defaultOpen ?? conversations[0]?.id ?? "");
  const open = conversations.find((c) => c.id === openId);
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
        await markMessageNotificationsRead("messages");
        router.refresh();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once from deep link
  }, [preferOpenUserId]);

  const openConvo = (id: string) => {
    setOpenId(id);
    start(async () => {
      await markTeamRead(id);
      await markMessageNotificationsRead("messages");
      router.refresh();
    });
  };
  const startDirect = (p: TeamPersonProp) => start(async () => {
    const res = await openTeamDirect(p.orgId, p.userId);
    if (res.ok && res.data) { setOpenId(res.data.conversationId); await markMessageNotificationsRead("messages"); router.refresh(); } else toast.error(res.ok ? "Could not open chat." : res.error);
  });
  const startWorkplace = (w: TeamWorkplaceProp) => start(async () => {
    const res = await openTeamWorkplace(w.orgId, w.workplaceId, w.label);
    if (res.ok && res.data) { setOpenId(res.data.conversationId); await markMessageNotificationsRead("messages"); router.refresh(); } else toast.error(res.ok ? "Could not open room." : res.error);
  });
  if (!conversations.length && !people.length && !workplaces.length) {
    return <p className="text-sm text-muted-foreground">Team chat appears when you have an active employment. Hiring chats stay separate and are not workplace access.</p>;
  }
  return (
    <div className="grid gap-4 md:grid-cols-[260px_1fr]">
      <div className="space-y-3">
        <ul className="divide-y divide-border rounded-lg border border-border">
          {conversations.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => openConvo(c.id)} aria-current={openId === c.id ? "true" : undefined} className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${openId === c.id ? "bg-surface-subtle font-medium" : ""}`}>
                <Avatar name={c.title} className="size-7 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                {c.unread ? <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg">{c.unread}</span> : null}
              </button>
            </li>
          ))}
          {!conversations.length ? <li className="px-3 py-2 text-sm text-muted-foreground">No team conversations yet.</li> : null}
        </ul>
        {people.length ? (
          <div>
            <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">New message — person</p>
            <ul className="space-y-1">{people.slice(0, 12).map((p) => <li key={p.userId}><button type="button" disabled={pending} onClick={() => startDirect(p)} className="flex w-full items-center gap-2 rounded-md border border-border px-2 py-1.5 text-left text-sm hover:bg-surface-subtle"><Avatar name={p.name} className="size-7 text-[10px]" /><span className="min-w-0 truncate">{p.name} <span className="text-muted-foreground">· {p.role} · {p.orgName}</span></span></button></li>)}</ul>
          </div>
        ) : null}
        {workplaces.length ? (
          <div>
            <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Workplace rooms</p>
            <ul className="space-y-1">{workplaces.map((w) => <li key={w.workplaceId}><button type="button" disabled={pending} onClick={() => startWorkplace(w)} className="w-full rounded-md border border-border px-2 py-1.5 text-left text-sm hover:bg-surface-subtle">{w.label} <span className="text-muted-foreground">· {w.orgName}</span></button></li>)}</ul>
          </div>
        ) : null}
      </div>
      <div className="flex min-h-[32rem] flex-col rounded-lg border border-border">
        {open ? (
          <>
            <p className="border-b border-border px-3 py-2 text-sm font-medium">{open.title}</p>
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <MessageThread
                fill
                messages={open.messages}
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
        ) : <p className="p-3 text-sm text-muted-foreground">Choose a person or workplace to start.</p>}
      </div>
    </div>
  );
}
