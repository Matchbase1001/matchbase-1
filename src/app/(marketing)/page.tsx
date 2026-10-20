import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarClock, MapPin, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/marketing/sections";
import { AudienceCta, CoveragePreview, WorkforceFaq, WorkforceFeatures } from "@/components/marketing/workforce-story";

export const metadata: Metadata = {
  title: "Matchbase | Find work that fits. Build a team that works.",
  description: "Explore availability-based hiring for Australian shift-based teams, plus Matchbase's developing connected roster, onboarding, timesheet and native payroll workflow.",
};

export default function HomePage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <p className="text-sm font-semibold text-primary">For Australian people and teams</p>
            <h1 className="mt-4 text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl lg:text-6xl">
              Find work that fits.
              <br />
              Build a team that works.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
              The right skills matter. So do the right hours. Matchbase brings employers and job seekers together around what each side actually needs.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/employers">
                  I’m hiring <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/signup">I’m looking for work</Link>
              </Button>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">Explore hiring today. Roster-to-payroll tools are being developed.</p>
          </div>
          <CoveragePreview />
        </div>
      </section>
      <Section id="for-employers" eyebrow="For employers" title="Hire for the hours your business needs." description="A strong CV is only useful if the person can work when you need them.">
        <div className="grid gap-8 md:grid-cols-3">
          {[
            { icon: CalendarClock, title: "Make the hours clear", body: "Define the role, working times and essential requirements before reviewing candidates." },
            { icon: MapPin, title: "See why someone fits", body: "Compare relevant skills, availability and preferences, with reasons you can review." },
            { icon: Wallet, title: "Keep the next step visible", body: "Move from applications to interviews and offers, with workforce and native payroll tools on the roadmap." },
          ].map(({ icon: Icon, title, body }) => (
            <article key={title}>
              <Icon aria-hidden className="size-6 text-primary" />
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </article>
          ))}
          <div className="md:col-span-3">
            <Button asChild variant="secondary">
              <Link href="/employers">
                See Matchbase for employers <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </Section>
      <Section
        id="for-employees"
        eyebrow="For job seekers"
        title="Your availability is part of your value."
        description="Looking for Sunday shifts, school-friendly hours or work closer to home? Start with what works for you."
        tone="surface"
      >
        <div className="mx-auto max-w-3xl">
          <ul className="grid gap-5 text-base sm:grid-cols-2">
            {[
              "Set your hours, pay and location preferences.",
              "See the reasons a role matches your profile.",
              "Keep applications and interview steps together.",
              "Choose whether to opt in to employer discovery.",
            ].map((t) => (
              <li key={t} className="border-l-2 border-primary pl-4 leading-relaxed">
                {t}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/signup">Create a free profile</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/login?demo=1">Try the job seeker demo</Link>
            </Button>
          </div>
        </div>
      </Section>
      <Section
        id="how-it-works"
        eyebrow="The connected workflow we’re building"
        title="One place. A clear next step."
        description="Find → hire → onboard → roster → approve time → pay. Hiring is available to explore in the demo; the complete connected workflow is still being built."
      >
        <ol className="grid gap-6 md:grid-cols-3">
          {[
            ["01", "Start with the actual need", "A role and its required hours, or a gap your existing team cannot cover."],
            ["02", "Choose the right person", "Review matches, applications and interviews. The employer approves the hire."],
            ["03", "Carry the details forward", "Our goal is to reuse agreed details through onboarding, shifts, timesheets and native payroll."],
          ].map(([n, title, body]) => (
            <li key={n}>
              <p className="text-sm font-semibold text-primary">{n}</p>
              <h3 className="mt-3 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ol>
      </Section>
      <WorkforceFeatures />
      <WorkforceFaq />
      <AudienceCta />
    </>
  );
}
