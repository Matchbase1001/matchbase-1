import type { Metadata } from "next";
import Link from "next/link";
import { Bell, CheckCircle2 } from "lucide-react";
import { ClarificationCard } from "@/components/candidate/clarification-card";
import { MessagesInbox, type InboxChat } from "@/components/candidate/messages-inbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { isConversationUnread } from "@/lib/chat/inbox";
import { messagePreview } from "@/lib/chat/message";
import { formatDate, isPast, relativeTime } from "@/lib/utils";
import { getSessionUser } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";
import { TeamSection } from "@/components/workforce/team-section";
import { RecordEnquiryCard, RecordEnquiryUnavailable } from "@/components/workforce/record-enquiry-card";
import { EmploymentInvitationCard } from "@/components/candidate/employment-invitation-card";
import { ENQUIRY_ABOUT_LABEL } from "@/lib/workforce/record-enquiry";
import { candidateInvitationProps } from "@/server/services/employment-invitations";
import { loadAuthorisedRecordEnquiry } from "@/server/queries/record-enquiry";
import { loadHiringChatContext, loadOrgName } from "@/server/queries/messaging-auth";
import { loadSupabaseCandidate } from "@/server/auth/supabase-context";

export const metadata: Metadata = { title: "Messages" };

const STATUS_TEXT = { answered: "Answered", declined: "Not answered", expired: "Expired", cancelled: "Withdrawn by employer", pending: "Waiting" } as const;

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; about?: string; aboutId?: string; conversationId?: string }>;
}) {
  // A candidate record is NOT required: imported employees use Team messages
  // here without any applicant profile. Hiring sections render only when an
  // applicant profile exists.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const mode = dataMode();
  const state = mode === "demo" ? db() : null;
  const candidate =
    mode === "demo"
      ? user.candidateId
        ? state!.candidates.find((c) => c.id === user.candidateId)
        : undefined
      : user.candidateId
        ? await loadSupabaseCandidate(user.id, user.candidateId)
        : null;
  const sp = await searchParams;
  const view = sp.view === "team" || sp.about ? "team" : "hiring";
  const wantsEnquiry = !!(sp.about && sp.aboutId);
  const enquiry = wantsEnquiry
    ? loadAuthorisedRecordEnquiry({
        actorUserId: user.id,
        side: "employee",
        permissions: [],
        isOrgMember: false,
        about: sp.about,
        aboutId: sp.aboutId,
      })
    : null;
  const mine =
    mode === "demo" && candidate
      ? state!.clarifications.filter((c) => c.candidateId === candidate.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];
  const pending = mine.filter((c) => c.status === "pending");
  const history = mine.filter((c) => c.status !== "pending").slice(0, 30);
  const org = (id: string) => (mode === "demo" ? state!.organisations.find((o) => o.id === id)?.name ?? "Employer" : "Employer");
  const job = (id: string) => (mode === "demo" ? state!.jobs.find((j) => j.id === id)?.title ?? "Role" : "Role");
  const notifications =
    mode === "demo" ? state!.notifications.filter((n) => n.userId === user.id).slice(0, 15) : [];
  const chats = candidate
    ? (await listConversations({ candidateId: candidate.id })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    : [];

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
      lastSenderName: lastFromThem ? `Teammate · ${orgName}` : last ? "You" : undefined,
    });
  }

  const invitations = mode === "demo" && candidate ? candidateInvitationProps(state!, candidate.id) : [];
  const showTeam = view === "team" || !candidate;
  const showHiring = view === "hiring" && !!candidate;
  return (
    <>
      <PageHeader
        eyebrow="Inbox"
        title="Talk hiring and team"
        description="One inbox, two views. Team access comes from active employment — never from an application."
      />
      <nav aria-label="Message views" className="mb-5 flex gap-1 border-b border-border">
        <Link href="/candidate/messages?view=team" aria-current={showTeam && !showHiring ? "page" : undefined} className={`border-b-2 px-3 py-2 text-sm font-medium ${showTeam && !showHiring ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>Team</Link>
        {candidate ? <Link href="/candidate/messages?view=hiring" aria-current={showHiring ? "page" : undefined} className={`border-b-2 px-3 py-2 text-sm font-medium ${showHiring ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>Hiring</Link> : null}
      </nav>
      {showTeam ? (
        <section className="mb-6 space-y-3" aria-labelledby="team-h">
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
          <TeamSection
            userId={user.id}
            conversationId={sp.conversationId}
            preferOpenUserId={enquiry?.ok ? enquiry.preferOpenUserId : undefined}
          />
        </section>
      ) : null}
      {showHiring ? (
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
            <p className="text-xs text-muted-foreground">
              Employers can ask at most {candidate?.notificationPrefs?.maxClarificationsPerWeek ?? 5} questions per week.{" "}
              <Link href="/candidate/settings" className="text-primary hover:underline">
                Change this limit
              </Link>
            </p>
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
      ) : null}
    </>
  );
}
