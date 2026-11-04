import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, Link2, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/marketing/sections";
import { CoveragePreview, WorkforceFaq } from "@/components/marketing/workforce-story";

export const metadata: Metadata = {
  title: "Matchbase | Hiring and Teams for Australian workplaces",
  description:
    "Matchbase is one platform with two focused products: Hiring for recruitment, and Teams for scheduling, time and payroll preparation — connected when you enable both.",
};

export default function HomePage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <p className="text-sm font-semibold text-primary">Matchbase</p>
            <h1 className="mt-4 text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl lg:text-6xl">
              Hire people.
              <br />
              Run the team.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
              One account and organisation identity. Two focused products — Matchbase Hiring for recruitment, Matchbase Teams for workforce management. Use one or both.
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
