import { env } from "@/config/env";
import { Logo } from "@/components/brand/logo";
import { CandidateNav } from "@/components/shell/candidate-nav";
import { NotificationsBell, UserMenu } from "@/components/shell/topbar-menus";
import { ThemeToggle } from "@/components/theme";
import { isConversationUnread } from "@/lib/chat/inbox";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";

export default async function CandidateLayout({ children }: LayoutProps<"/candidate">) {
  const { user, candidate } = await requireCandidate();
  const state = db();
  const notifications = state.notifications
    .filter((n) => n.userId === user.id)
    .slice(0, 20)
    .map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: !!n.readAt }));
  const pendingQuestions = state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending").length;
  const unreadChats = listConversations().filter((c) => c.candidateId === candidate.id && isConversationUnread(c, user.id)).length;
  const badges = {
    messages: pendingQuestions + unreadChats,
    invitations: state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending").length,
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo href="/candidate/dashboard" />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <NotificationsBell items={notifications} />
            <UserMenu name={candidate.fullName} email={user.email} subtitle="Candidate" demo={env.APP_DATA_MODE === "demo" && user.isDemo} currentPersona="candidate" profileHref="/candidate/dashboard" />
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-2 sm:px-4">
          <CandidateNav badges={badges} />
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
