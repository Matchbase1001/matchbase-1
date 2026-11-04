import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  ClipboardList,
  Clock,
  CreditCard,
  MessageSquare,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/marketing/sections";

export const metadata: Metadata = {
  title: "Matchbase Teams | Schedule, manage and pay your team",
  description:
    "Invite and onboard employees, publish schedules, review time and leave, prepare payroll and keep team communication together — without requiring a recruitment vacancy.",
};

const CAPABILITIES = [
  { icon: UserPlus, title: "Add or invite employees", body: "Bring people in through invitations and onboarding drafts. Teams-only customers do not need a vacancy or application." },
  { icon: UsersRound, title: "Onboard starters", body: "Collect employment details, documents and workplace assignment before activation — with clear blockers for the right person." },
  { icon: CalendarDays, title: "Build and publish schedules", body: "Plan shifts, cover gaps and share published schedules with the people who need them." },
  { icon: Clock, title: "Record and review time", body: "Attendance, timesheets and exceptions stay under Time — the same records that feed authorised payroll prep." },
  { icon: ClipboardList, title: "Manage leave and staffing requests", body: "Leave, swaps and cover requests with impact visibility for supervisors who have permission." },
  { icon: CreditCard, title: "Prepare payroll", body: "Calculate and review pay runs from approved time. Live payment, statutory reporting and signing remain scoped to what the release actually supports." },
  { icon: MessageSquare, title: "Team communication", body: "Workplace messages stay with the team — separate from Hiring candidate conversations." },
];

export default function TeamsProductPage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <p className="text-sm font-semibold text-primary">Matchbase Teams</p>
          <h1 className="mt-4 max-w-3xl text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl">
            Schedule, manage and pay your team.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Workforce tools for onboarding, scheduling, time, leave, payroll preparation and team messages — without requiring Matchbase Hiring or a recruitment application.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/employers/signup?product=teams">
                Get started with Teams <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/employers/login?demo=1&product=teams">Explore Teams demo</Link>
            </Button>
          </div>
          <p className="mt-5 text-sm text-muted-foreground">
            Scheduling, time and payroll preparation are available in the product. Live bank payments and statutory filing are not marketed as complete unless your release confirms them.
          </p>
        </div>
      </section>
      <Section eyebrow="What Teams covers" title="Day-to-day workforce management." description="Employees use My work. Managers use Manage team when they have permission.">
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
        eyebrow="Optional connection"
        title="Hiring can feed Teams — it does not have to."
        description="Accepted offers from Matchbase Hiring can create one onboarding draft when Teams is enabled. Organisations that only need workforce tools start here."
      >
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
          <Button asChild>
            <Link href="/hiring">See Matchbase Hiring</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/pricing">Compare product access</Link>
          </Button>
        </div>
      </Section>
    </>
  );
}
