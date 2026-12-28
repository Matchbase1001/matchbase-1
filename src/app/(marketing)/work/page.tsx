import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarClock,
  CalendarDays,
  Clock,
  MessageSquareText,
  ShieldCheck,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Faq, Section } from "@/components/marketing/sections";

export const metadata: Metadata = {
  title: "Matchbase for employees | Find work and run your week",
  description:
    "Create a personal Matchbase profile to find work, apply, and keep applications together. After you join a workplace, use Teams for your schedule, time and messages.",
};

const FIND_WORK = [
  {
    icon: UserRoundPlus,
    title: "Create one personal profile",
    body: "Add your details, availability and resume once. That profile is yours — separate from any employer workspace.",
  },
  {
    icon: BriefcaseBusiness,
    title: "Find work that fits",
    body: "Browse open roles, check the hours, location and pay, then apply to the jobs that match how you can work.",
  },
  {
    icon: CalendarClock,
    title: "Show when you can work",
    body: "Set your weekly availability so employers can see whether the shift pattern actually fits your life.",
  },
  {
    icon: MessageSquareText,
    title: "Keep hiring in one place",
    body: "Follow applications, invitations, interview times and employer messages without chasing updates across email and job boards.",
  },
];

const AT_WORK = [
  {
    icon: CalendarDays,
    title: "See your schedule",
    body: "Open published shifts for the workplace you joined, so you know when you are on and where you need to be.",
  },
  {
    icon: Clock,
    title: "Record your time",
    body: "Clock in, review hours and keep timesheets with the same workplace record your manager uses.",
  },
  {
    icon: UsersRound,
    title: "Stay in touch with the team",
    body: "Workplace messages stay with your team. Hiring conversations stay separate from day-to-day work chat.",
  },
  {
    icon: ShieldCheck,
    title: "Keep your work details together",
    body: "Employment information, availability and workplace updates live on your employee side after you join.",
  },
];

const STEPS = [
  { number: "01", title: "Join", body: "Create a free profile, or sign in if you already have one." },
  { number: "02", title: "Find work", body: "Look through roles, apply, and keep every application in one place." },
  { number: "03", title: "Connect", body: "Reply to invitations, interviews and employer questions as they come in." },
  { number: "04", title: "Work", body: "If you join a workplace, use Teams for your schedule, time and team messages." },
];

const FAQS = [
  {
    q: "Does it cost anything to look for work?",
    a: "No. Creating a profile, applying and answering employer questions is free. Employers pay for the hiring tools.",
  },
  {
    q: "Is my employee profile the same as an employer account?",
    a: "No. Your personal profile is for finding work and, later, for your own shifts and workplace details. An employer account is for hiring and managing a team.",
  },
  {
    q: "Who can see my profile?",
    a: "Employers you apply to can see that application. Other employers can discover you only if you choose to opt in, and you can turn that off.",
  },
  {
    q: "What happens after I get the job?",
    a: "If the workplace uses Matchbase Teams, you can open your schedule, record time and message the team from the employee side of the same account.",
  },
];

function EmployeeWeekPreview() {
  return (
    <div className="rounded-3xl border border-card-border bg-surface p-5 shadow-card sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-navy">Your week on Matchbase</p>
        <span className="rounded-full bg-primary-soft px-3 py-1 text-xs text-primary">Employee side</span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Find work first. After you join, the same account covers the workplace.</p>
      <ol className="mt-6 space-y-4 text-sm">
        {[
          ["Set when you can work", "Share the days and hours that actually fit."],
          ["Apply to a role", "Send your profile, availability and resume to that employer."],
          ["Follow the application", "See invitations, interviews and messages in one place."],
          ["Open your shifts", "Once you join a team, check the roster and record your time."],
        ].map(([title, body], i) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-semibold text-primary">{i + 1}</span>
            <div>
              <p className="font-semibold">{title}</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Worker-facing public homepage. Employers have their own overview at /employers. */
export default function FindWorkPage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <p className="text-sm font-semibold text-primary">For people looking for work</p>
            <h1 className="mt-4 text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl lg:text-6xl">Find work that fits your hours.</h1>
            <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
              Matchbase for employees is your personal side of the platform. Create a profile, apply for roles, and keep applications together. After you join a workplace, the same account opens your schedule, time and team messages.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/signup">
                  Join now <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">Finding jobs and applying are free. Your job search stays private unless you choose to be discoverable.</p>
          </div>
          <EmployeeWeekPreview />
        </div>
      </section>

      <Section
        id="how-it-works"
        eyebrow="How it works"
        title="From joining to your first shift."
        description="The employee side covers looking for work, then the workplace tools you use after you are hired."
      >
        <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step) => (
            <li key={step.number}>
              <p className="text-sm font-semibold text-primary">{step.number}</p>
              <h3 className="mt-1 text-lg font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="find-work"
        tone="surface"
        eyebrow="Finding work"
        title="Apply with the details employers actually need."
        description="Your profile, availability and applications stay on the employee side, separate from an employer hiring workspace."
      >
        <div className="grid gap-8 sm:grid-cols-2">
          {FIND_WORK.map(({ icon: Icon, title, body }) => (
            <article key={title}>
              <Icon aria-hidden className="size-6 text-primary" />
              <h3 className="mt-4 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section
        id="at-work"
        eyebrow="After you join"
        title="The same account runs your working week."
        description="When a workplace invites you onto Matchbase Teams, you can see shifts, record time and message the team without creating a second login."
      >
        <div className="grid gap-8 sm:grid-cols-2">
          {AT_WORK.map(({ icon: Icon, title, body }) => (
            <article key={title}>
              <Icon aria-hidden className="size-6 text-primary" />
              <h3 className="mt-4 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section id="faq" tone="surface" title="A few things worth knowing">
        <Faq items={FAQS} />
      </Section>

      <section className="px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-7xl rounded-2xl bg-sidebar px-6 py-12 text-center text-white">
          <h2 className="text-3xl font-semibold">Ready to join Matchbase?</h2>
          <p className="mx-auto mt-4 max-w-xl text-sidebar-muted">Create a free employee profile, or sign in if you already have one.</p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/signup">
                Join now <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/login">Sign in</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
