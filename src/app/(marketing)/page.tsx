import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CalendarClock, Link2, Search, TrendingUp, UserRoundPlus, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LifecycleCircle } from "@/components/marketing/lifecycle-circle";
import { Section } from "@/components/marketing/sections";
import { CoveragePreview, WorkforceFaq } from "@/components/marketing/workforce-story";

export const metadata: Metadata = {
  title: "Matchbase | Hiring and Teams for Australian workplaces",
  description:
    "Matchbase is one platform for the employment lifecycle: Hiring to discover and connect people, and Teams to manage the workplace. Use one or both.",
};

export default function HomePage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <p className="text-sm font-semibold text-primary">Matchbase</p>
            <h1 className="mt-4 text-3xl leading-tight font-semibold tracking-tight text-navy sm:text-4xl lg:text-5xl">
              DISCOVER. CONNECT. MANAGE. GROW.
            </h1>
            <p className="mt-4 text-xl font-semibold text-navy sm:text-2xl">Hire people. Run the team.</p>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">
              One platform for the whole employment lifecycle. Matchbase Hiring finds people. Matchbase Teams runs the workplace. Use one or both.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/hiring">
                  Matchbase Hiring <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/teams">Matchbase Teams</Link>
              </Button>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">
              Looking for work?{" "}
              <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
                Create a free profile
              </Link>
              {" · "}
              <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
                Sign in
              </Link>
            </p>
          </div>
          <LifecycleCircle />
        </div>
      </section>

      <Section
        id="lifecycle"
        eyebrow="One loop"
        title="Four stages. One employment lifecycle."
        description="A business discovers a suitable person, hires them, runs the workplace, and that record makes the next match more specific."
      >
        <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Search, number: "01", title: "Discover", body: "Search, matching, and hiring availability help the right people and businesses find each other." },
            { icon: UserRoundPlus, number: "02", title: "Connect", body: "Applications, invitations, interviews, and offers are how someone joins a workplace." },
            { icon: CalendarClock, number: "03", title: "Manage", body: "Teams runs this workplace: availability, the roster, time, messages, and payroll preparation." },
            { icon: TrendingUp, number: "04", title: "Grow", body: "The employment record stays with the person and feeds the next match." },
          ].map((stage) => {
            const Icon = stage.icon;
            return (
              <li key={stage.number}>
                <Icon aria-hidden className="size-6 text-primary" />
                <p className="mt-4 text-sm font-semibold text-primary">{stage.number}</p>
                <h3 className="mt-1 text-lg font-semibold">{stage.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{stage.body}</p>
              </li>
            );
          })}
        </ol>
      </Section>

      <section className="border-y border-border bg-surface">
        <div className="mx-auto max-w-xl px-4 py-16 sm:px-6 sm:py-20">
          <CoveragePreview />
        </div>
      </section>

      <Section
        id="products"
        eyebrow="Two products"
        title="Focused tools. Shared foundation."
        description="You do not need both. Enable Hiring, Teams, or Hiring + Teams for your organisation."
      >
        <div className="grid gap-8 md:grid-cols-2">
          <article className="rounded-xl border border-border bg-surface p-8">
            <BriefcaseBusiness aria-hidden className="size-7 text-primary" />
            <h3 className="mt-4 text-xl font-semibold">Matchbase Hiring</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Vacancies, candidate discovery, applications, clarifications, interviews, offers and hiring communication.
            </p>
            <Button asChild className="mt-6" variant="secondary">
              <Link href="/hiring">
                Explore Hiring <ArrowRight aria-hidden />
              </Link>
            </Button>
          </article>
          <article className="rounded-xl border border-border bg-surface p-8">
            <UsersRound aria-hidden className="size-7 text-primary" />
            <h3 className="mt-4 text-xl font-semibold">Matchbase Teams</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Employee invitations, onboarding, schedules, attendance and timesheets, leave, payroll preparation and team messages.
            </p>
            <Button asChild className="mt-6" variant="secondary">
              <Link href="/teams">
                Explore Teams <ArrowRight aria-hidden />
              </Link>
            </Button>
          </article>
        </div>
      </Section>

      <Section
        id="connected"
        tone="surface"
        eyebrow="Connected journey"
        title="Hire once. Carry the details forward."
        description="When both products are enabled, an accepted offer can create one Teams onboarding draft with agreed role, workplace, start date and pay — without duplicating private hiring notes."
      >
        <div className="mx-auto flex max-w-3xl flex-col items-start gap-6 sm:flex-row sm:items-center">
          <Link2 aria-hidden className="size-8 shrink-0 text-primary" />
          <p className="text-sm leading-relaxed text-muted-foreground">
            Hiring-only organisations keep accepted outcomes ready for later. Teams-only organisations invite and onboard people without creating recruitment records. Personal Job Search stays private and separate from employer Hiring.
          </p>
        </div>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href="/pricing">View pricing</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </Section>

      <WorkforceFaq />
    </>
  );
}
