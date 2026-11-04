import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  FileCheck2,
  MessageSquareText,
  Search,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/marketing/sections";

export const metadata: Metadata = {
  title: "Matchbase Hiring | Find and hire people",
  description:
    "Define vacancies, discover candidates, review applications, coordinate interviews and issue offers — with a clear handoff into Matchbase Teams when your organisation enables workforce tools.",
};

const CAPABILITIES = [
  { icon: BriefcaseBusiness, title: "Define a vacancy", body: "Publish roles with clear hours, requirements and pay so candidates know what the work actually needs." },
  { icon: Search, title: "Discover suitable candidates", body: "Search your talent pool and marketplace with explainable match reasons — essentials first, then preferences." },
  { icon: UsersRound, title: "Review applications", body: "Shortlist, compare and move people through your pipeline without losing context." },
  { icon: MessageSquareText, title: "Resolve missing information", body: "Ask targeted clarification questions when one detail is blocking a confident decision." },
  { icon: CalendarDays, title: "Coordinate interviews", body: "Propose times, collect feedback and keep interview steps visible for everyone involved." },
  { icon: FileCheck2, title: "Issue and track offers", body: "Send offers, track acceptance, and when Teams is enabled transfer agreed details into one onboarding draft." },
];

export default function HiringProductPage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <p className="text-sm font-semibold text-primary">Matchbase Hiring</p>
          <h1 className="mt-4 max-w-3xl text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl">
            Find and hire people for the hours your business needs.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Recruitment tools for defining vacancies, reviewing candidates, clarifying details, interviewing and issuing offers — without forcing every organisation to buy workforce management.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/employers/signup?product=hiring">
                Get started with Hiring <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/employers/login?demo=1&product=hiring">Explore hiring demo</Link>
            </Button>
          </div>
          <p className="mt-5 text-sm text-muted-foreground">Hiring is available to explore. Connecting accepted hires into Teams is optional when that product is enabled.</p>
        </div>
      </section>
      <Section eyebrow="What Hiring covers" title="Recruitment from vacancy to offer." description="Keep applications, clarifications, interviews and offers in one place.">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map(({ icon: Icon, title, body }) => (
            <article key={title}>
              <Icon aria-hidden className="size-6 text-primary" />
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </article>
          ))}
        </div>
      </Section>
      <Section
        tone="surface"
        eyebrow="Connected when you need it"
        title="Accepted hires can move into Teams."
        description="When your organisation enables Matchbase Teams, accepted offers can create one linked onboarding draft with agreed role, workplace, start date and pay details — without copying private interview notes."
      >
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
          <Button asChild>
            <Link href="/teams">See Matchbase Teams</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/pricing">Compare product access</Link>
          </Button>
        </div>
      </Section>
    </>
  );
}
