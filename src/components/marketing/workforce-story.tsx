import Link from "next/link";
import { ArrowRight, CalendarClock, UsersRound, ClipboardCheck, Clock, FileSignature, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Faq, Section } from "./sections";

export function CoveragePreview() {
  return (
    <div className="rounded-2xl border border-border bg-surface p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-navy">A better way to fill Sunday</p>
        <span className="rounded-full bg-primary-soft px-3 py-1 text-xs text-primary">Illustrative workflow</span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Retail team · Sunday, 9 am–5 pm</p>
      <div className="my-6 grid grid-cols-3 gap-2 border-y border-border py-5 text-center">
        {[
          ["2", "People needed"],
          ["1", "Team member available"],
          ["8", "Hours still uncovered"],
        ].map(([n, label]) => (
          <div key={label}>
            <p className="text-3xl font-semibold text-navy">{n}</p>
            <p className="mt-1 text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <ol className="space-y-4 text-sm">
        {[
          ["Check your team", "Consider availability, agreed hours and approved leave."],
          ["Find someone for this gap", "Recommend opted-in candidates who can work Sunday, 9 am–5 pm."],
          ["You choose who joins", "Review applications, interview and approve an offer before the shift is filled."],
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
      <p className="mt-6 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
        Our product direction: connect each uncovered shift to hiring. Coverage planning is a demo; complete automatic rostering and this connected workflow are in development.
      </p>
    </div>
  );
}

const features = [
  {
    icon: UsersRound,
    title: "Find a better fit",
    status: "Explore in the hiring demo",
    body: "Match job requirements with skills, availability, pay expectations and location. Understand why someone fits.",
  },
  {
    icon: ClipboardCheck,
    title: "Keep hiring moving",
    status: "Explore in the hiring demo",
    body: "Bring applications, shortlists, interviews and employer decisions into one shared hiring workspace.",
  },
  {
    icon: CalendarClock,
    title: "Plan around real availability",
    status: "Workforce demo · automation in development",
    body: "Our goal: build a roster around your team's conditions and turn the hours left uncovered into a clear hiring need.",
  },
  {
    icon: FileSignature,
    title: "Give new starters a clear path",
    status: "Workforce demo",
    body: "Explore offers, versioned contracts and onboarding tasks in a single journey. Production signing and secure onboarding need further work.",
  },
  { icon: Clock, title: "Connect shifts with timesheets", status: "Workforce demo", body: "Explore assignments, submitted hours and manager approvals before they reach a pay run." },
  {
    icon: Wallet,
    title: "Make payday part of the journey",
    status: "Native payroll in development",
    body: "Our own Australian payroll is the goal. Current calculations and bank-file demonstrations are synthetic; live payroll is unavailable.",
  },
];

export function WorkforceFeatures() {
  return (
    <Section
      id="features"
      eyebrow="One connected direction"
      title="From finding people to running your team"
      description="Explore the hiring experience today, and see the workforce tools taking shape. Feature status is shown below."
      tone="surface"
    >
      <div className="grid gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <article key={f.title}>
            <f.icon aria-hidden className="size-6 text-primary" />
            <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
            <p className="mt-2 text-xs font-semibold text-primary">{f.status}</p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
          </article>
        ))}
      </div>
    </Section>
  );
}

export function WorkforceFaq() {
  return (
    <Section id="faq" title="A few things worth knowing">
      <Faq
        items={[
          {
            q: "Can Matchbase automatically build my whole roster?",
            a: "Not yet. The current workforce demo includes coverage planning. Whole-roster generation using contracted hours, availability, leave and working rules is in development.",
          },
          {
            q: "Can I run live Australian payroll?",
            a: "Not yet. Payroll calculations, payslips and ABA export are demonstrations using synthetic data. Live pay runs, ATO STP reporting, superannuation and verified award calculations require further implementation, testing and compliance signoff.",
          },
          {
            q: "Will Matchbase hire or contact someone automatically?",
            a: "The intended workflow recommends candidates for uncovered hours. Employers retain control of contact, interviews, offers and hiring; a recommendation does not fill a shift.",
          },
          {
            q: "Who is Matchbase designed for?",
            a: "Australian businesses with flexible, casual and part-time teams, and people looking for work that fits their availability, location and pay preferences.",
          },
        ]}
      />
    </Section>
  );
}

export function AudienceCta() {
  return (
    <section className="px-4 py-16 sm:px-6">
      <div className="mx-auto max-w-7xl rounded-2xl bg-sidebar px-6 py-12 text-center text-white">
        <h2 className="text-3xl font-semibold">Start with the right fit.</h2>
        <p className="mx-auto mt-4 max-w-xl text-sidebar-muted">Explore Matchbase from either side of the hiring journey.</p>
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/employers/login?demo=1">
              Explore employer demo <ArrowRight aria-hidden />
            </Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href="/login?demo=1">Explore job seeker demo</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
