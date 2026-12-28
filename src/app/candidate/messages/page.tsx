import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Bell, CheckCircle2 } from "lucide-react";
import { ClarificationCard } from "@/components/candidate/clarification-card";
import { MessagesInbox, type InboxChat } from "@/components/candidate/messages-inbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isConversationUnread } from "@/lib/chat/inbox";
import { messagePreview } from "@/lib/chat/message";
import { PRODUCT_PREF_KEY } from "@/lib/products/types";
import { formatDate, isPast, relativeTime } from "@/lib/utils";
import { redirectUnlessActiveTeam, userHasActiveTeam } from "@/server/auth/candidate-teams";
import { getSessionUser } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { listConversations } from "@/server/services/chat";
import { TeamSection } from "@/components/workforce/team-section";
import { RecordEnquiryCard, RecordEnquiryUnavailable } from "@/components/workforce/record-enquiry-card";
import { EmploymentInvitationCard } from "@/components/candidate/employment-invitation-card";
import { ENQUIRY_ABOUT_LABEL } from "@/lib/workforce/record-enquiry";
import { loadAuthorisedRecordEnquiry } from "@/server/queries/record-enquiry";
import { loadHiringChatContext, loadOrgName, loadProfileNames } from "@/server/queries/messaging-auth";
import { loadSupabaseCandidate } from "@/server/auth/supabase-context";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadCandidateMessagesExtras } from "@/server/queries/candidate-messages";

export const metadata: Metadata = { title: "Messages" };

const STATUS_TEXT = { answered: "Answered", declined: "Not answered", expired: "Expired", cancelled: "Withdrawn by employer", pending: "Waiting" } as const;

function candidateMessagesHref(
  view: "team" | "hiring",
  sp: { about?: string; aboutId?: string; conversationId?: string; employment?: string },
) {
  const params = new URLSearchParams({ view });
  if (sp.employment) params.set("employment", sp.employment);
  if (sp.conversationId) params.set("conversationId", sp.conversationId);
  if (sp.about) params.set("about", sp.about);
  if (sp.aboutId) params.set("aboutId", sp.aboutId);
  return `/candidate/messages?${params.toString()}`;
}

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; about?: string; aboutId?: string; conversationId?: string; employment?: string }>;
}) {
  // A candidate record is NOT required: imported employees use Team messages
  // here without any applicant profile. Hiring sections render only when an
  // applicant profile exists.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const mode = dataMode();
  const candidate =
    mode === "demo"
      ? user.candidateId
        ? db().candidates.find((c) => c.id === user.candidateId)
        : undefined
      : user.candidateId
        ? await loadSupabaseCandidate(user.id, user.candidateId)
        : null;
  const sp = await searchParams;
  const explicitView = sp.view === "team" || sp.view === "hiring" ? sp.view : null;
  if (!explicitView) {
    const productPref = (await cookies()).get(PRODUCT_PREF_KEY)?.value;
    const openTeam = !!sp.about || productPref === "teams";
    if (openTeam && (await userHasActiveTeam(user))) redirect(candidateMessagesHref("team", sp));
    if (candidate) redirect(candidateMessagesHref("hiring", sp));
    redirect(candidateMessagesHref("team", sp));
  }
  const view = explicitView === "team" || sp.about || !candidate ? "team" : "hiring";
  if (view === "team" || !candidate) {
    await redirectUnlessActiveTeam(user);
    const wantsEnquiry = !!(sp.about && sp.aboutId);
    const enquiry = wantsEnquiry
      ? await loadAuthorisedRecordEnquiry({
          actorUserId: user.id,
          side: "employee",
          permissions: [],
          isOrgMember: false,
          about: sp.about,
          aboutId: sp.aboutId,
        })
      : null;
    return (
      <>
        <header className="mb-4">
          <h1 className="text-2xl font-semibold tracking-tight text-navy">Messages</h1>
        </header>
        <section className="flex min-h-[calc(100dvh-14rem)] flex-col gap-3" aria-labelledby="team-h">
          <h2 id="team-h" className="sr-only">Team</h2>
          {enquiry?.ok ? (
            <RecordEnquiryCard card={enquiry.card} recipientName={enquiry.recipient?.name} />
          ) : wantsEnquiry ? (
            <RecordEnquiryUnavailable
              aboutLabel={
                sp.about && sp.about in ENQUIRY_ABOUT_LABEL
                  ? ENQUIRY_ABOUT_LABEL[sp.about as keyof typeof ENQUIRY_ABOUT_LABEL]
                  : undefined
              }
            />
          ) : null}
          <div className="min-h-0 flex-1">
            <TeamSection
              userId={user.id}
              conversationId={sp.conversationId}
              preferOpenUserId={enquiry?.ok ? enquiry.preferOpenUserId : undefined}
              layout="page"
            />
          </div>
        </section>
      </>
    );
  }

  const extras = await loadCandidateMessagesExtras(user.id, candidate.id);
  const mine = extras.clarifications;
  const pending = mine.filter((c) => c.status === "pending");
  const history = mine.filter((c) => c.status !== "pending").slice(0, 30);
  const org = extras.orgName;
  const job = extras.jobTitle;
  const notifications = extras.notifications.filter((n) => n.kind !== "message");
  const invitations = extras.invitations;

  const chats = (await listConversations({ candidateId: candidate.id })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const lastSenderNames = await loadProfileNames(
    chats.flatMap((c) => {
      const last = c.messages[c.messages.length - 1];
      return last && last.senderUserId !== user.id ? [last.senderUserId] : [];
    }),
  );

  const inbox: InboxChat[] = [];
  for (const c of chats) {
    const last = c.messages[c.messages.length - 1];
    const chatCtx = await loadHiringChatContext(c.orgId, c.candidateId);
    const jobTitle = chatCtx?.job?.title ?? "General enquiry";
    const orgName = chatCtx?.org.name ?? (await loadOrgName(c.orgId));
    const unread = isConversationUnread(c, user.id);
    const lastFromThem = last && last.senderUserId !== user.id;
    inbox.push({
      id: c.id,
      title: orgName,
      subtitle: jobTitle,
      href: `/candidate/messages/${c.id}`,
      preview: messagePreview(last),
      updatedLabel: relativeTime(c.updatedAt),
      unread,
      starred: !!c.candidateStarred,
      hasMessages: c.messages.length > 0,
      lastSenderName: lastFromThem ? (lastSenderNames.get(last.senderUserId) ?? orgName) : last ? "You" : undefined,
    });
  }

  return (
    <>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-navy">Messages</h1>
      </header>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {invitations.length ? (
            <section className="space-y-2" aria-labelledby="emp-inv-h">
              <h2 id="emp-inv-h" className="text-base font-semibold">Company invitations {invitations.some((i) => i.status === "pending") ? <Badge tone="warning">{invitations.filter((i) => i.status === "pending").length} waiting</Badge> : null}</h2>
              <p className="text-xs text-muted-foreground">An invitation to join a company is not an ordinary message. Nothing starts and no workplace opens until you accept.</p>
              {invitations.map((inv) => <EmploymentInvitationCard key={inv.id} inv={inv} />)}
            </section>
          ) : null}
          <MessagesInbox chats={inbox} heading="Chats by employer" emptyMessage="No chats yet. An employer can message you from your application." />

          <section className="space-y-3" aria-labelledby="pending-h">
            <h2 id="pending-h" className="text-base font-semibold">
              Questions waiting for you {pending.length ? <Badge tone="warning">{pending.length}</Badge> : null}
            </h2>
            {pending.length ? (
              pending.map((c) => (
                <ClarificationCard
                  key={c.id}
                  item={{
                    id: c.id,
                    question: c.question,
                    reason: c.reason,
                    answerType: c.answerType,
                    options: c.options,
                    dueAt: c.dueAt,
                    overdue: isPast(c.dueAt),
                    orgName: org(c.orgId),
                    jobTitle: job(c.jobId),
                  }}
                />
              ))
            ) : (
              <p className="flex items-center gap-2 rounded-lg bg-positive-bg p-3 text-sm text-positive-fg">
                <CheckCircle2 className="size-4" aria-hidden /> You&apos;re all caught up.
              </p>
            )}
          </section>

          {history.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Previous questions</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {history.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm">
                      <div className="min-w-0">
                        <p>{c.question}</p>
                        <p className="text-xs text-muted-foreground">
                          {org(c.orgId)} · {job(c.jobId)} · {formatDate(c.createdAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        {c.status === "answered" ? <p className="font-medium">{typeof c.response?.value === "boolean" ? (c.response.value ? "Yes" : "No") : String(c.response?.value ?? "")}</p> : null}
                        <p className="text-xs text-muted-foreground">{STATUS_TEXT[c.status]}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="size-4" aria-hidden /> Updates
            </CardTitle>
            <CardDescription>In-app only. Email delivery isn&apos;t configured in this environment.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {notifications.length === 0 ? <li className="px-5 py-6 text-center text-sm text-muted-foreground">No updates yet.</li> : null}
              {notifications.map((n) => (
                <li key={n.id} className="px-5 py-3">
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="line-clamp-2 text-[13px] text-muted-foreground">{n.body}</p>
                  <p className="text-xs text-muted-foreground">{relativeTime(n.createdAt)}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
