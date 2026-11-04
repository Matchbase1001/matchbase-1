import Link from "next/link";
import { redirect } from "next/navigation";
import { Briefcase, CircleAlert, CircleCheck, ClipboardCheck, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { env } from "@/config/env";
import { LoginForm } from "@/components/auth/login-form";
import { OAuthButtons, OrDivider } from "@/components/auth/oauth-buttons";
import { OAuthSignupForm } from "@/components/auth/oauth-signup-form";
import { SignupForm } from "@/components/auth/signup-form";
import { SiteLogo, SITES, type Site } from "@/components/marketing/site-chrome";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DemoNotice } from "@/components/ui/misc";
import { demoLogin } from "@/server/actions/auth";
import { readPendingSignup } from "@/server/auth/oauth-signup";
import { PROVIDER_LABELS, signInOptions } from "@/server/auth/oidc";
import { getSessionUser, homeFor } from "@/server/auth/session";
import { DEMO_MEMBER_PROFILES, DEMO_PASSWORD } from "@/server/demo/seed";

type SearchParams = Record<string, string | string[] | undefined>;

const ACCOUNT_TYPE = { seeker: "candidate", platform: "candidate", employer: "employer" } as const;

/** Page frame for sign-in and signup on either site. */
export function AuthShell({ site, children }: { site: Site; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <SiteLogo site={site} />
        <Link href={SITES[site].home} className="text-sm text-muted-foreground hover:text-foreground">
          {site === "employer" ? "Back to employer site" : "Back to site"}
        </Link>
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
        {children}
      </main>
    </div>
  );
}

function ErrorBanner({ message, testId }: { message: string; testId?: string }) {
  return (
    <p role="alert" data-testid={testId} className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {message}
    </p>
  );
}

function SwitchSite({ site }: { site: Site }) {
  return site === "employer" ? (
    <p className="text-center text-xs text-muted-foreground">
      Looking for work?{" "}
      <Link href="/signup" className="font-medium text-primary hover:underline">
        Create a job seeker profile
      </Link>
    </p>
  ) : (
    <p className="text-center text-xs text-muted-foreground">
      Hiring?{" "}
      <Link href="/employers/signup" className="font-medium text-primary hover:underline">
        Create an employer account
      </Link>
    </p>
  );
}

function authAudience(site: Site): "employer" | "seeker" {
  return site === "employer" ? "employer" : "seeker";
}

// ---------------------------------------------------------------------------
// Log in
// ---------------------------------------------------------------------------

const PERSONAS = {
  employer: [
    { id: "owner", name: "Maya Chen", role: "Employer · Owner", org: "Northwind Collective", icon: Briefcase, blurb: "Full access: jobs, matching, simulator, billing." },
    {
      id: "recruiter",
      name: "Daniel Okafor",
      role: "Employer · Recruiter",
      org: "Northwind Collective",
      icon: ClipboardCheck,
      blurb: "Screens applicants, sends clarifications, schedules interviews.",
    },
    { id: "hiring_manager", name: "Priya Raman", role: "Employer · Hiring manager", org: "Northwind Collective", icon: UsersRound, blurb: "Sees only assigned vacancies and leaves feedback." },
    { id: "hybe_owner", name: "Andy Kang", role: "Employer · Owner", org: "Hybe Collective", icon: Briefcase, blurb: "Fresh account: no jobs or applicants yet — for clean employer-side testing." },
    { id: "platform_admin", name: "Alex Morgan", role: "Platform admin", org: "Operations", icon: ShieldCheck, blurb: "Aggregated platform metrics — no candidate PII by default." },
  ],
  seeker: [{ id: "candidate", name: "Jonah Kim", role: "Job seeker", org: "Sydney", icon: UserRound, blurb: "Answers clarifications, manages availability and privacy." }],
} as const;

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  not_configured: "That sign-in option isn't set up on this site yet. Sign in with your email instead.",
  cancelled: "Sign-in was cancelled. Choose an option to try again.",
  state: "That sign-in link expired or was opened in a different browser. Please try again.",
  exchange: "We couldn't finish signing you in. Please try again.",
  token: "We couldn't confirm your sign-in. Please try again.",
  unverified_email: "Your email address hasn't been confirmed with that provider yet. Confirm it there, or sign in with your email here.",
  wrong_account: "That account isn't linked to the person who's signed in.",
};

export async function LoginScreen({ site, searchParams: sp }: { site: Site; searchParams: SearchParams }) {
  const productIntent = typeof sp.product === "string" ? sp.product : undefined;
  const productNext =
    productIntent === "teams" ? "/app/teams" : productIntent === "hiring" || productIntent === "both" ? "/app/hiring" : undefined;
  const next =
    typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//")
      ? sp.next
      : productNext;
  const session = await getSessionUser();
  if (session && !sp.demo) redirect(next ?? homeFor(session.user));
  const demoMode = env.APP_DATA_MODE === "demo";
  const oauthError = typeof sp.oauth_error === "string" ? (Object.hasOwn(OAUTH_ERROR_MESSAGES, sp.oauth_error) ? OAUTH_ERROR_MESSAGES[sp.oauth_error] : OAUTH_ERROR_MESSAGES.exchange) : undefined;
  const employer = site === "employer";
  const personas = PERSONAS[employer ? "employer" : "seeker"];

  return (
    <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-[1fr_1.2fr]">
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="text-xl">{employer ? "Employer sign in" : "Sign in"}</CardTitle>
          <CardDescription>{employer ? "Welcome back. Sign in to manage your jobs and team." : "Welcome back. Sign in to find work and manage your applications."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {sp.reset === "1" ? (
            <p role="status" className="flex items-start gap-2 rounded-md bg-intelligence-soft px-3 py-2 text-sm text-intelligence-text">
              <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> Your password was updated. Sign in with your new password.
            </p>
          ) : null}
          {oauthError ? <ErrorBanner message={oauthError} testId="oauth-error" /> : null}
          <OAuthButtons options={signInOptions()} next={next} site={authAudience(site)} />
          <OrDivider label="or sign in with email" />
          <LoginForm next={next} site={authAudience(site)} />
          <p className="text-center text-sm text-muted-foreground">
            New here?{" "}
            <Link href={SITES[site].signup} className="font-medium text-primary hover:underline">
              {employer ? "Create an employer account" : "Create a free profile"}
            </Link>
          </p>
        </CardContent>
      </Card>

      {demoMode ? (
        <Card id="demo">
          <CardHeader>
            <CardTitle className="text-xl">Explore the interactive demo</CardTitle>
            <CardDescription>
              Choose a persona to sign in instantly. All organisations, people and activity are fictional. Demo accounts also accept the password{" "}
              <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_PASSWORD}</code>.
              {employer ? (
                <>
                  {" "}
                  Personal passcodes for billing, team and settings: Maya <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_maya.passcode}</code>, Daniel{" "}
                  <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_daniel.passcode}</code>, Priya{" "}
                  <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_priya.passcode}</code>, Andy{" "}
                  <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_andy.passcode}</code>.
                </>
              ) : null}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {personas.map((p) => (
              <form key={p.id} action={demoLogin}>
                <input type="hidden" name="persona" value={p.id} />
                {next ? <input type="hidden" name="next" value={next} /> : null}
                <button
                  type="submit"
                  className="group flex w-full items-center gap-3 rounded-lg border border-border bg-surface p-3 text-left transition-colors hover:border-primary/50 hover:bg-primary-soft/40 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <p.icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-semibold">{p.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {p.role} · {p.org}
                      </span>
                    </span>
                    <span className="block text-xs text-muted-foreground">{p.blurb}</span>
                  </span>
                  <span className="text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">Enter →</span>
                </button>
              </form>
            ))}
            <DemoNotice className="mt-3">
              {employer
                ? "Suggested path: sign in as Maya, open “Retail Team Member — Pitt Street”, change a requirement, then request a clarification from Jonah."
                : "Suggested path: sign in as Jonah, browse recommended jobs, answer an employer's question and update your availability."}
            </DemoNotice>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sign up
// ---------------------------------------------------------------------------

export function SignupScreen({
  site,
  productIntent,
}: {
  site: Site;
  /** Public CTA preference only — not proof of subscription entitlement. */
  productIntent?: "hiring" | "teams" | "both" | null;
}) {
  const employer = site === "employer";
  const intentLabel =
    productIntent === "teams"
      ? "Matchbase Teams"
      : productIntent === "hiring"
        ? "Matchbase Hiring"
        : productIntent === "both"
          ? "Hiring and Teams"
          : null;
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">{employer ? "Create your employer account" : "Create your free profile"}</CardTitle>
        <CardDescription>
          {employer
            ? intentLabel
              ? `Start on the free plan — no credit card needed. We’ll open ${intentLabel} after setup. Product access still follows your organisation entitlement and permissions.`
              : "Start on the free plan — no credit card needed. Choose Hiring, Teams, or both for your organisation after sign-in."
            : "Job seekers never pay. This creates a job seeker profile for finding work."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <OAuthButtons options={signInOptions()} site={authAudience(site)} verb="Sign up" />
        <OrDivider label="or sign up with email" />
        <SignupForm accountType={ACCOUNT_TYPE[site]} productIntent={productIntent} />
        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link href={SITES[site].login} className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
        <SwitchSite site={site} />
      </CardContent>
    </Card>
  );
}

/** After Google/Apple: asks for whatever they didn't share. The account type comes from the site, never the form. */
export async function CompleteSignupScreen({ site }: { site: Site }) {
  const pending = await readPendingSignup();
  if (!pending) {
    const session = await getSessionUser();
    redirect(session ? homeFor(session.user) : SITES[site].signup);
  }
  const provider = PROVIDER_LABELS[pending.provider];
  const employer = site === "employer";
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">{employer ? "Finish creating your employer account" : "Finish creating your profile"}</CardTitle>
        <CardDescription>
          {pending.email ? (
            <>
              You&apos;re signed in with {provider} as <span className="font-medium text-foreground">{pending.email}</span>.{" "}
            </>
          ) : (
            <>You&apos;re signed in with {provider}. </>
          )}
          We&apos;ve filled in what {provider} shared and only ask for what&apos;s missing. There&apos;s no password to set.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <OAuthSignupForm accountType={ACCOUNT_TYPE[site]} initialName={pending.name ?? ""} providerLabel={provider} verifiedEmail={pending.email} suggestedEmail={pending.suggestedEmail} />
        <p className="text-center text-sm text-muted-foreground">
          Not you?{" "}
          <Link href={SITES[site].login} className="font-medium text-primary hover:underline">
            Use a different account
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
