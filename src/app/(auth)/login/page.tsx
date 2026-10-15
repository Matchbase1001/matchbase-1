import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Briefcase, CircleAlert, ShieldCheck, UserRound, UsersRound, ClipboardCheck } from "lucide-react";
import { env } from "@/config/env";
import { LoginForm } from "@/components/auth/login-form";
import { OAuthButtons, OrDivider } from "@/components/auth/oauth-buttons";
import { signInOptions } from "@/server/auth/oidc";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DemoNotice } from "@/components/ui/misc";
import { demoLogin } from "@/server/actions/auth";
import { getSessionUser, homeFor } from "@/server/auth/session";
import { DEMO_MEMBER_PROFILES, DEMO_PASSWORD } from "@/server/demo/seed";

export const metadata: Metadata = { title: "Sign in" };

const PERSONAS = [
  { id: "owner", name: "Maya Chen", role: "Employer · Owner", org: "Northwind Collective", icon: Briefcase, blurb: "Full access: jobs, matching, simulator, billing." },
  { id: "recruiter", name: "Daniel Okafor", role: "Employer · Recruiter", org: "Northwind Collective", icon: ClipboardCheck, blurb: "Screens applicants, sends clarifications, schedules interviews." },
  { id: "hiring_manager", name: "Priya Raman", role: "Employer · Hiring manager", org: "Northwind Collective", icon: UsersRound, blurb: "Sees only assigned vacancies and leaves feedback." },
  { id: "candidate", name: "Sam Rivera", role: "Candidate", org: "Job seeker in Sydney", icon: UserRound, blurb: "Answers clarifications, manages availability and privacy." },
  { id: "platform_admin", name: "Alex Morgan", role: "Platform admin", org: "Operations", icon: ShieldCheck, blurb: "Aggregated platform metrics — no candidate PII by default." },
] as const;

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  not_configured: "That sign-in option isn't set up on this site yet. Sign in with your email instead.",
  cancelled: "Sign-in was cancelled. Choose an option to try again.",
  state: "That sign-in link expired or was opened in a different browser. Please try again.",
  exchange: "We couldn't finish signing you in. Please try again.",
  token: "We couldn't confirm your sign-in. Please try again.",
  unverified_email: "Your email address hasn't been confirmed with that provider yet. Confirm it there, or sign in with your email here.",
  wrong_account: "That account isn't linked to the person who's signed in.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const session = await getSessionUser();
  if (session && !sp.demo) redirect(next ?? homeFor(session.user));
  const demoMode = env.APP_DATA_MODE === "demo";
  const oauthError =
    typeof sp.oauth_error === "string" ? (Object.hasOwn(OAUTH_ERROR_MESSAGES, sp.oauth_error) ? OAUTH_ERROR_MESSAGES[sp.oauth_error] : OAUTH_ERROR_MESSAGES.exchange) : undefined;

  return (
    <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-[1fr_1.2fr]">
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="text-xl">Sign in</CardTitle>
          <CardDescription>Welcome back. Sign in to your employer or candidate account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {oauthError ? (
            <p role="alert" data-testid="oauth-error" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {oauthError}
            </p>
          ) : null}
          <OAuthButtons options={signInOptions()} next={next} />
          <OrDivider label="or sign in with email" />
          <LoginForm next={next} />
          <p className="text-center text-sm text-muted-foreground">
            New here?{" "}
            <Link href="/signup" className="font-medium text-primary hover:underline">
              Create an account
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
              <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_PASSWORD}</code>. Personal passcodes for billing, team and settings: Maya{" "}
              <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_maya.passcode}</code>, Daniel{" "}
              <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_daniel.passcode}</code>, Priya{" "}
              <code className="rounded bg-neutral-bg px-1 py-0.5 text-xs">{DEMO_MEMBER_PROFILES.usr_priya.passcode}</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {PERSONAS.map((p) => (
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
              Suggested path: sign in as Maya, open “Retail Team Member — Pitt Street”, change a requirement, request a clarification from Sam, then switch to Sam to answer it.
            </DemoNotice>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
