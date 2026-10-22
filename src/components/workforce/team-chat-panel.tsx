"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { markTeamRead, openTeamDirect, openTeamWorkplace, sendTeamMessage } from "@/server/actions/team-chat";

export interface TeamConvoProp {
  id: string;
  orgId: string;
  kind: "direct" | "workplace";
  title: string;
  unread: number;
  messages: { id: string; senderUserId: string; senderName: string; body: string; at: string; mine: boolean }[];
}
export interface TeamPersonProp { orgId: string; orgName: string; userId: string; name: string; role: string }
export interface TeamWorkplaceProp { orgId: string; orgName: string; workplaceId: string; label: string }

/** Team tab: employment-authorised workplace messaging. In-app only — no real-time, push or SMS is claimed. */
export function TeamChatPanel({ conversations, people, workplaces, defaultOpen }: { conversations: TeamConvoProp[]; people: TeamPersonProp[]; workplaces: TeamWorkplaceProp[]; defaultOpen?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [openId, setOpenId] = useState(defaultOpen ?? conversations[0]?.id ?? "");
  const [draft, setDraft] = useState("");
  const open = conversations.find((c) => c.id === openId);

  const openConvo = (id: string) => { setOpenId(id); start(async () => { await markTeamRead(id); router.refresh(); }); };
  const startDirect = (p: TeamPersonProp) => start(async () => {
    const res = await openTeamDirect(p.orgId, p.userId);
    if (res.ok && res.data) { setOpenId(res.data.conversationId); router.refresh(); } else toast.error(res.ok ? "Could not open chat." : res.error);
  });
  const startWorkplace = (w: TeamWorkplaceProp) => start(async () => {
    const res = await openTeamWorkplace(w.orgId, w.workplaceId, w.label);
    if (res.ok && res.data) { setOpenId(res.data.conversationId); router.refresh(); } else toast.error(res.ok ? "Could not open room." : res.error);
  });
  const send = () => {
    if (!open || !draft.trim()) return;
    const body = draft;
    // Idempotency key per send attempt — generated in the event handler, not during render.
    // eslint-disable-next-line react-hooks/purity
    const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setDraft("");
    start(async () => {
      const res = await sendTeamMessage(open.id, body, clientId);
      if (res.ok) router.refresh(); else { toast.error(res.error); setDraft(body); }
    });
  };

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
      <div className="flex min-h-64 flex-col rounded-lg border border-border">
        {open ? (
          <>
            <p className="border-b border-border px-3 py-2 text-sm font-medium">{open.title}</p>
            <ul className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
              {open.messages.map((m) => (
                <li key={m.id} className={cn("flex max-w-[85%] items-start gap-2", m.mine ? "ml-auto flex-row-reverse" : "mr-auto")}>
                  <Avatar name={m.senderName} tone={m.mine ? "primary" : "neutral"} className="mt-0.5 size-8 ring-1 ring-border" />
                  <div className={cn("min-w-0", m.mine && "flex flex-col items-end")}>
                    <p className={cn("mb-1 flex items-baseline gap-2 text-[11px]", m.mine && "flex-row-reverse")}>
                      <span className="font-medium text-foreground">{m.mine ? "You" : m.senderName}</span>
                      <span className="text-muted-foreground">{new Date(m.at).toLocaleString("en-AU")}</span>
                    </p>
                    <div className={cn("px-3 py-2 text-sm", m.mine ? "rounded-2xl rounded-tr-md bg-primary text-primary-foreground" : "rounded-2xl rounded-tl-md bg-surface-subtle")}>
                      <p className="whitespace-pre-line">{m.body}</p>
                    </div>
                  </div>
                </li>
              ))}
              {!open.messages.length ? <li className="text-sm text-muted-foreground">No messages yet. A message here never approves a roster or leave change.</li> : null}
            </ul>
            <form className="flex gap-2 border-t border-border p-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <label className="sr-only" htmlFor="team-draft">Message</label>
              <Input id="team-draft" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write a team message…" />
              <Button type="submit" disabled={pending || !draft.trim()}>Send</Button>
            </form>
          </>
        ) : <p className="p-3 text-sm text-muted-foreground">Choose a person or workplace to start.</p>}
      </div>
    </div>
  );
}
