import { Suspense } from "react";
import { redirect } from "next/navigation";
import { env } from "@/config/env";
import { Logo } from "@/components/brand/logo";
import { CandidateBottomBar, CandidateNav, CandidateSidebar, type CandidateStage } from "@/components/shell/candidate-nav";
import { NotificationsBell, UserMenu } from "@/components/shell/topbar-menus";
import { ThemeToggle } from "@/components/theme";
import { candidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { isConversationUnread } from "@/lib/chat/inbox";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";

export default async function CandidateLayout({ children }: LayoutProps<"/candidate">) {
  // A candidate record is NOT required for the work portal: imported employees
  // sign in with an employment record only. Pages that need an applicant
  // profile still enforce it themselves.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const state = db();
  const candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
  const allNotifications = state.notifications.filter((n) => n.userId === user.id);
  const notifications = allNotifications
    .slice(0, 20)
    .map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: !!n.readAt }));
  const unreadBySection = allNotifications.reduce(
    (acc, n) => {
      if (n.readAt) return acc;
      const section = candidateNotificationSection(n);
      if (section === "job_search") acc.jobSearch += 1;
      else acc.myJob += 1;
      return acc;
    },
    { jobSearch: 0, myJob: 0 },
  );
  const pendingQuestions = candidate ? state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending").length : 0;
  const unreadChats = candidate ? listConversations().filter((c) => c.candidateId === candidate.id && isConversationUnread(c, user.id)).length : 0;
  const badges = {
    messages: pendingQuestions + unreadChats,
    invitations: candidate ? state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending").length : 0,
    jobSearchNotifications: unreadBySection.jobSearch,
    myJobNotifications: unreadBySection.myJob,
  };
  // Lifecycle stage: pipeline labels never grant workplace access — only an
  // accepted formal offer (Getting started) or an activated employment (My Job).
  const employments = (state.employees ?? []).filter((e) => e.userId === user.id || (candidate && e.candidateId === candidate.id));
  const liveEmployments = employments.filter((e) => e.status !== "ended" && e.status !== "inactive");
  const acceptedOffer = candidate
    ? (state.offers ?? []).some((o) => o.status === "accepted" && state.applications.some((a) => a.id === o.applicationId && a.candidateId === candidate.id))
    : false;
  // Ended-only employment does not keep the person in a workplace stage — they can still open My Job via the workspace switch for history.
  const stage: CandidateStage = liveEmployments.some((e) => e.status === "active")
    ? "working"
    : acceptedOffer || liveEmployments.length
      ? "getting_started"
      : "seeking";

  const stageLabel = stage === "working" ? "Employee" : stage === "getting_started" ? "New starter" : "Candidate";
  return (
    <div className="min-h-screen bg-background lg:flex">
      <Suspense fallback={<aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block" aria-hidden />}>
        <CandidateSidebar name={candidate?.fullName ?? user.name} subtitle={stageLabel} badges={badges} />
      </Suspense>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <span className="lg:hidden"><Logo href="/candidate/dashboard" /></span>
            <span className="hidden lg:block" aria-hidden />
            <div className="flex items-center gap-1">
              <ThemeToggle />
              <NotificationsBell items={notifications} inboxHref="/candidate/notifications" />
              <UserMenu
                userId={user.id}
                name={candidate?.fullName ?? user.name}
                email={user.email}
                subtitle={stageLabel}
                demo={env.APP_DATA_MODE === "demo" && user.isDemo}
                currentPersona="candidate"
                profileHref="/candidate/profile"
                avatarSrc={candidate?.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
              />
            </div>
          </div>
          <div className="mx-auto max-w-6xl px-2 sm:px-4">
            <Suspense fallback={null}>
              <CandidateNav badges={badges} stage={stage} />
            </Suspense>
          </div>
        </header>
        <main id="main" className="relative mx-auto w-full max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8 md:pb-8">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--primary)_16%,transparent),transparent_55%),radial-gradient(ellipse_at_top_right,color-mix(in_oklab,var(--navy)_10%,transparent),transparent_50%)]"
          />
          <div className="relative">{children}</div>
        </main>
      </div>
      <Suspense fallback={null}>
        <CandidateBottomBar badges={badges} stage={stage} />
      </Suspense>
    </div>
  );
}
