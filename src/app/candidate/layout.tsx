import { Suspense } from "react";
import { WelcomeGate } from "@/components/auth/welcome-gate";
import { MessagingDock, type DockText } from "@/components/messaging/messaging-dock";
import { candidateMessagingDock } from "@/server/queries/messaging-dock";
import { cookies } from "next/headers";
import { env } from "@/config/env";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { CandidateBottomBar, CandidateNav, CandidateProductBar, CandidateSidebar, type CandidateStage } from "@/components/shell/candidate-nav";
import { VerificationToneProvider } from "@/components/shell/section-subnav";
import { NotificationsBell, UserMenu } from "@/components/shell/topbar-menus";
import { PremiumNavButton } from "@/components/premium/premium-nav";
import { ThemeToggle } from "@/components/theme";
import { candidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { isConversationUnread } from "@/lib/chat/inbox";
import { memberHasHiringAccess, memberHasTeamsManageAccess, orgProductEntitlements } from "@/lib/products/access";
import { hasWorkPortalMembership, redirectEmployerAwayFromCandidateShell, TEAMS_MANAGE_HOME, TEAMS_MY_WORK_HOME } from "@/lib/products/routing";
import { PRODUCT_PREF_KEY, type ProductId } from "@/lib/products/types";
import { getEmployerContext, getSessionUser } from "@/server/auth/session";
import { loadSupabaseCandidate } from "@/server/auth/supabase-context";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { listEmploymentsForUser, listNotificationsForUser } from "@/server/queries/workplace";
import { listConversations } from "@/server/services/chat";
import { availabilityCompletion, profileCompletion } from "@/lib/beta/completion";
import { accountVerificationTone, type AccountVerificationTone } from "@/lib/profile/verification-centre";
import { betaNotificationVisible, isBetaMode, preferencesHrefBlocked, syncBetaReminders, verifyHrefBlocked } from "@/server/beta/mode";
import { hasPremium } from "@/server/premium/access";
import { perfLog, perfStart } from "@/server/perf-log";

/** The candidate shell reads the session cookie on every request. */
export const dynamic = "force-dynamic";

export default async function CandidateLayout({ children }: LayoutProps<"/candidate">) {
  const started = perfStart();
  try {
  // A candidate record is NOT required for the work portal: imported employees
  // sign in with an employment record only. Pages that need an applicant
  // profile still enforce it themselves.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const mode = dataMode();
  const employerCtxPromise = getEmployerContext();

  let candidateName: string | undefined;
  let candidatePhotoUploadedAt: string | undefined;
  let notifications: { id: string; title: string; body: string; href?: string; createdAt: string; read: boolean }[] = [];
  let badges = {
    messages: 0,
    invitations: 0,
    jobSearchNotifications: 0,
    myJobNotifications: 0,
    profile: 0,
    availability: 0,
  };
  const beta = await isBetaMode();
  const productPref: ProductId = (await cookies()).get(PRODUCT_PREF_KEY)?.value === "teams" ? "teams" : "hiring";
  let stage: CandidateStage = "seeking";
  let hasLiveEmployment = false;
  let teamsUnlocked = false;
  let verificationTone: AccountVerificationTone | null = null;

  if (mode === "demo") {
    const state = db();
    const candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
    candidateName = candidate?.fullName;
    candidatePhotoUploadedAt = candidate?.photo?.uploadedAt;
    if (candidate) {
      verificationTone = accountVerificationTone({
        experience: candidate.experience,
        identity: candidate.identityVerification,
      });
    }
    if (beta && candidate) await syncBetaReminders(user.id, candidate);
    const allNotifications = state.notifications.filter((n) => n.userId === user.id && betaNotificationVisible(n.sourceKey, beta));
    notifications = allNotifications
      .slice(0, 20)
      .map((n) => ({ id: n.id, title: n.title, body: n.body, href: verifyHrefBlocked(n.href, beta) || preferencesHrefBlocked(n.href, beta) ? undefined : n.href, createdAt: n.createdAt, read: !!n.readAt }));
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
    const unreadChats = candidate
      ? (await listConversations({ candidateId: candidate.id })).filter((c) => isConversationUnread(c, user.id)).length
      : 0;
    badges = {
      messages: pendingQuestions + unreadChats,
      invitations: candidate ? state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending").length : 0,
      jobSearchNotifications: unreadBySection.jobSearch,
      myJobNotifications: unreadBySection.myJob,
      profile: beta && candidate && state.applications.some((application) => application.candidateId === candidate.id) && profileCompletion(candidate) !== "completed" ? 1 : 0,
      availability: beta && candidate && state.applications.some((application) => application.candidateId === candidate.id) && availabilityCompletion(candidate.availability) !== "completed" ? 1 : 0,
    };
    const employments = (state.employees ?? []).filter((e) => e.userId === user.id || (candidate && e.candidateId === candidate.id));
    const liveEmployments = employments.filter((e) => e.status !== "ended" && e.status !== "inactive");
    hasLiveEmployment = liveEmployments.length > 0;
    teamsUnlocked = hasWorkPortalMembership(employments.map((e) => e.status));
    const acceptedOffer = candidate
      ? (state.offers ?? []).some((o) => o.status === "accepted" && state.applications.some((a) => a.id === o.applicationId && a.candidateId === candidate.id))
      : false;
    stage = liveEmployments.some((e) => e.status === "active")
      ? "working"
      : acceptedOffer || liveEmployments.length
        ? "getting_started"
        : "seeking";
  } else {
    // Production: notifications + employments via supabase helpers. Messaging /
    // invitations / clarifications stay gated empty until adapters land (no db()).
    const [allNotifications, employments, candidate, conversations] = await Promise.all([
      listNotificationsForUser(user.id),
      listEmploymentsForUser(user.id, { candidateId: user.candidateId }),
      user.candidateId ? loadSupabaseCandidate(user.id, user.candidateId) : Promise.resolve(null),
      user.candidateId ? listConversations({ candidateId: user.candidateId }) : Promise.resolve([]),
    ]);
    candidateName = candidate?.fullName;
    candidatePhotoUploadedAt = candidate?.photo?.uploadedAt;
    if (candidate) {
      verificationTone = accountVerificationTone({
        experience: candidate.experience,
        identity: candidate.identityVerification,
      });
    }
    notifications = allNotifications
      .slice(0, 20)
      .map((n) => ({ id: n.id, title: n.title, body: n.body, href: verifyHrefBlocked(n.href, beta) || preferencesHrefBlocked(n.href, beta) ? undefined : n.href, createdAt: n.createdAt, read: !!n.readAt }));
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
    const unreadChats = candidate ? conversations.filter((c) => isConversationUnread(c, user.id)).length : 0;
    badges = {
      messages: unreadChats,
      invitations: 0,
      jobSearchNotifications: unreadBySection.jobSearch,
      myJobNotifications: unreadBySection.myJob,
      profile: 0,
      availability: 0,
    };
    const liveEmployments = employments.filter((e) => e.status !== "ended" && e.status !== "inactive");
    hasLiveEmployment = liveEmployments.length > 0;
    teamsUnlocked = hasWorkPortalMembership(employments.map((e) => e.status));
    stage = liveEmployments.some((e) => e.status === "active")
      ? "working"
      : liveEmployments.length
        ? "getting_started"
        : user.candidateId
          ? "seeking"
          : "seeking";
  }

  const stageLabel = stage === "working" ? "Employee" : stage === "getting_started" ? "New starter" : "Candidate";
  const employerCtx = await employerCtxPromise;
  const entitlements = employerCtx ? orgProductEntitlements(employerCtx.org) : null;
  const canManageTeams =
    !!employerCtx && !!entitlements?.teams && memberHasTeamsManageAccess(employerCtx.access.permissions);
  const canAccessHiring =
    !!employerCtx && !!entitlements?.hiring && memberHasHiringAccess(employerCtx.access.permissions);
  const awayFromCandidateShell = redirectEmployerAwayFromCandidateShell({
    hasLiveEmployment,
    candidateId: user.candidateId,
    hasEmployerContext: !!employerCtx,
    canManageTeams,
    canAccessHiring,
  });
  if (awayFromCandidateShell) redirect(awayFromCandidateShell);
  const dock = await candidateMessagingDock({ id: user.id, name: candidateName ?? user.name, candidateId: user.candidateId }).catch(() => null);
  const dockText: DockText = {
    hiringInbox: "/candidate/messages?view=hiring",
    teamInbox: "/candidate/messages?view=team",
    settings: "/candidate/settings",
    hiringLabel: "Jobs",
    teamLabel: "Team",
    emptyHiring: "No chats with employers yet. When an employer messages you about a job, it shows here.",
  };
  return (
    <VerificationToneProvider tone={verificationTone}>
    <div className="min-h-screen bg-background lg:flex">
      <Suspense fallback={<aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block" aria-hidden />}>
        <CandidateSidebar
          name={candidateName ?? user.name}
          subtitle={stageLabel}
          userId={user.id}
          badges={badges}
          stage={stage}
          canManageTeams={canManageTeams}
          canAccessHiring={canAccessHiring}
          teamsUnlocked={teamsUnlocked}
          betaMode={beta}
          productPref={productPref}
        />
      </Suspense>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-border bg-surface">
          <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <span className="lg:hidden">
              <Logo href="/candidate/dashboard" />
            </span>
            <span className="hidden lg:block" aria-hidden />
            <div className="flex items-center gap-1">
              <Suspense fallback={null}>
                <PremiumNavButton joined={await hasPremium(user.id)} comingSoon={beta} />
              </Suspense>
              <ThemeToggle />
              <NotificationsBell items={notifications} inboxHref="/candidate/notifications" />
              <UserMenu
                userId={user.id}
                name={candidateName ?? user.name}
                email={user.email}
                subtitle={stageLabel}
                showAccounts={(env.APP_DATA_MODE === "demo" || process.env.VERCEL_ENV === "preview") && user.isDemo}
                currentAccount="candidate"
                profileHref="/candidate/profile"
                avatarSrc={candidatePhotoUploadedAt ? `/candidate/profile/photo?v=${encodeURIComponent(candidatePhotoUploadedAt)}` : undefined}
                jobSearchHref={user.candidateId ? "/candidate/dashboard" : undefined}
                jobSearchSetupHref={!user.candidateId ? "/candidate/job-search/setup" : undefined}
                teamsMyWorkHref={teamsUnlocked ? TEAMS_MY_WORK_HOME : undefined}
                teamsManageHref={canManageTeams ? TEAMS_MANAGE_HOME : undefined}
                hiringHref={canAccessHiring ? "/app/hiring" : undefined}
              />
            </div>
          </div>
          <Suspense fallback={null}>
            <CandidateProductBar userId={user.id} teamsUnlocked={teamsUnlocked} productPref={productPref} />
          </Suspense>
          <div className="mx-auto max-w-[1400px] px-2 sm:px-4 lg:px-6">
            <Suspense fallback={null}>
              <CandidateNav badges={badges} stage={stage} canManageTeams={canManageTeams} betaMode={beta} productPref={productPref} teamsUnlocked={teamsUnlocked} />
            </Suspense>
          </div>
        </header>
        <main id="main" className="relative mx-auto w-full max-w-[1400px] px-4 py-6 pb-24 sm:px-6 sm:py-8 md:pb-8 lg:px-8">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--primary)_16%,transparent),transparent_55%),radial-gradient(ellipse_at_top_right,color-mix(in_oklab,var(--navy)_10%,transparent),transparent_50%)]"
          />
          <div className="relative">{children}</div>
        </main>
      </div>
      <Suspense fallback={null}>
        <CandidateBottomBar badges={badges} stage={stage} betaMode={beta} productPref={productPref} teamsUnlocked={teamsUnlocked} />
      </Suspense>
      <WelcomeGate />
      {dock && (dock.hiring.length || dock.workplace.length) ? (
        <div className="hidden md:block">
          <MessagingDock selfName={dock.selfName} hiring={dock.hiring} workplace={dock.workplace} text={dockText} />
        </div>
      ) : null}
    </div>
    </VerificationToneProvider>
  );
  } finally {
    perfLog("layout.candidate", started);
  }
}
