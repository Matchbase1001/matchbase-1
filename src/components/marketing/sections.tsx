import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  Check,
  Search,
  Send,
  UserRoundPlus,
  CircleHelp,
  ClipboardList,
  FileSpreadsheet,
  FlaskConical,
  Inbox,
  ListChecks,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Workflow,
  ArrowLeftRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_PLANS } from "@/lib/billing/plans";
import { cn } from "@/lib/utils";

export function Section({
  id,
  eyebrow,
  title,
  description,
  children,
  className,
  tone = "default",
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  tone?: "default" | "surface" | "navy";
}) {
  return (
    <section id={id} className={cn("py-20 sm:py-24", tone === "surface" && "bg-surface", tone === "navy" && "bg-sidebar text-sidebar-foreground", className)}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          {eyebrow ? <p className={cn("text-sm font-semibold", tone === "navy" ? "text-intelligence" : "text-primary")}>{eyebrow}</p> : null}
          <h2 className={cn("mt-2 text-3xl font-semibold tracking-tight sm:text-4xl", tone === "navy" ? "text-white" : "text-navy")}>{title}</h2>
          {description ? <p className={cn("mt-4 text-base", tone === "navy" ? "text-sidebar-muted" : "text-muted-foreground")}>{description}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

export const CORE_FEATURES = [
  { icon: ListChecks, title: "Requirements builder", body: "Separate essential conditions from preferences, set weights, and preview how they shape your candidate pool.", intelligence: false },
  {
    icon: Sparkles,
    title: "Explainable matching",
    body: "A deterministic rules engine checks essentials first, then scores only the preferences you chose — with evidence for every result.",
    intelligence: true,
  },
  {
    icon: MessageSquareText,
    title: "Missing Information Autopilot",
    body: "Detects the exact detail blocking a confident match and asks the candidate a targeted question. Answers update the shortlist automatically.",
    intelligence: true,
  },
  { icon: FlaskConical, title: "What-if Hiring Simulator", body: "Relax experience, adjust pay or availability and see — before publishing anything — how your pool changes.", intelligence: true },
  { icon: ArrowLeftRight, title: "Two-way matching", body: "Candidates see whether a role fits their preferences too: pay, hours, location and arrangement, side by side.", intelligence: false },
  {
    icon: FileSpreadsheet,
    title: "Imports & hosted forms",
    body: "Share a mobile-friendly application link anywhere, or import existing applicants from CSV with validation and de-duplication.",
    intelligence: false,
  },
  { icon: Workflow, title: "Pipeline & interviews", body: "Kanban and table views, stage history, notes, feedback, and interview scheduling with candidate confirmation.", intelligence: false },
  { icon: ShieldCheck, title: "Privacy by design", body: "Tenant isolation, consent-based marketplace visibility, audit trails and fair-hiring safeguards are built in.", intelligence: false },
];

export function FeatureGrid({ features = CORE_FEATURES }: { features?: typeof CORE_FEATURES }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {features.map((f) => (
        <div key={f.title} className="rounded-xl border border-border bg-surface p-6">
          <div className={cn("flex size-10 items-center justify-center rounded-lg", f.intelligence ? "bg-intelligence-soft text-intelligence" : "bg-primary-soft text-primary")}>
            <f.icon className="size-5" aria-hidden />
          </div>
          <h3 className="mt-4 text-base font-semibold">{f.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
        </div>
      ))}
    </div>
  );
}

export function HowItWorks() {
  const steps = [
    { icon: ClipboardList, title: "Define what you need", body: "Create a vacancy and mark each requirement as essential or preferred." },
    { icon: Inbox, title: "Collect applications", body: "Share your hosted form link, or import applicants you already have." },
    { icon: Sparkles, title: "Screen & clarify automatically", body: "Essentials are checked, gaps are clarified with candidates, and preferences are scored." },
    { icon: UsersRound, title: "Review an actionable shortlist", body: "See who's ready, why, and what's missing — then decide and schedule interviews." },
  ];
  return (
    <ol className="grid gap-6 md:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} className="relative rounded-xl border border-border bg-surface p-6">
          <span className="text-xs font-semibold text-muted-foreground">Step {i + 1}</span>
          <s.icon className="mt-3 size-6 text-primary" aria-hidden />
          <h3 className="mt-3 text-base font-semibold">{s.title}</h3>
          <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

export function WorkflowIllustration() {
  const stages = [
    { label: "Applications", value: "2,400", sub: "from SEEK, Indeed, QR & imports" },
    { label: "Essentials checked", value: "Rules engine", sub: "unknown ≠ failure", teal: true },
    { label: "Clarifications", value: "Autopilot", sub: "targeted questions only", teal: true },
    { label: "Ready for review", value: "Shortlist", sub: "explained & evidenced" },
    { label: "Interviews", value: "Scheduled", sub: "candidate confirms" },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-5" aria-label="Recruitment workflow">
      {stages.map((s, i) => (
        <div key={s.label} className="relative">
          <div className={cn("h-full rounded-xl border p-5", s.teal ? "border-intelligence/40 bg-intelligence/10" : "border-sidebar-border bg-sidebar-accent")}>
            <p className="text-xs font-medium text-sidebar-muted">{s.label}</p>
            <p className={cn("mt-2 text-lg font-semibold", s.teal ? "text-intelligence" : "text-white")}>{s.value}</p>
            <p className="mt-1 text-xs text-sidebar-muted">{s.sub}</p>
          </div>
          {i < stages.length - 1 ? <ArrowRight aria-hidden className="absolute top-1/2 -right-3 z-10 hidden size-4 -translate-y-1/2 text-sidebar-muted md:block" /> : null}
        </div>
      ))}
    </div>
  );
}

export function PricingTable() {
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {DEFAULT_PLANS.map((p) => {
          const featured = p.id === "business";
          return (
            <div key={p.id} className={cn("flex flex-col rounded-xl border bg-surface p-6", featured ? "border-primary shadow-[0_12px_40px_-16px_rgba(53,99,233,0.45)]" : "border-border")}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">{p.name}</h3>
                {featured ? <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">Most complete</span> : null}
              </div>
              <p className="mt-4">
                {p.priceMonthly === null ? (
                  <span className="text-3xl font-semibold text-navy">Custom</span>
                ) : (
                  <>
                    <span className="text-3xl font-semibold text-navy">${p.priceMonthly}</span>
                    <span className="text-sm text-muted-foreground"> /month</span>
                  </>
                )}
              </p>
              <ul className="mt-6 flex-1 space-y-2.5">
                {p.highlights.map((h) => (
                  <li key={h} className="flex gap-2 text-sm">
                    <Check className="mt-0.5 size-4 shrink-0 text-intelligence" aria-hidden />
                    {h}
                  </li>
                ))}
              </ul>
              <Button asChild variant={featured ? "primary" : "secondary"} className="mt-6">
                <Link href={p.id === "enterprise" ? `mailto:sales@example.com` : `/employers/signup?plan=${p.id}`}>
                  {p.id === "enterprise" ? "Contact sales" : p.id === "free" ? "Start free" : `Choose ${p.name}`}
                </Link>
              </Button>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">Prices in USD and shown for illustration; plans and limits are configurable. Candidates never pay to apply or create a profile.</p>
    </div>
  );
}

export const EMPLOYER_FAQS = [
  {
    q: "Does the platform reject candidates automatically?",
    a: "No. The system recommends and explains; it never makes a final hiring decision. Candidates who don't meet an essential requirement are flagged for human review, and every override is documented.",
  },
  {
    q: "What happens when information is missing?",
    a: "Missing information is never treated as a failure. The Missing Information Autopilot asks a targeted question (for example, “Are you available to work on Saturdays until 8 PM?”) and recalculates the match when the candidate answers.",
  },
  {
    q: "Do I need a marketplace of job seekers to get value?",
    a: "No. Share your hosted application link on SEEK, Indeed, social media or your website, or import applicants via CSV. The marketplace is optional and opt-in for candidates.",
  },
  {
    q: "How is fairness handled?",
    a: "Matching only uses the job-related criteria you configure. Protected characteristics and their obvious proxies are blocked from requirements, photos and names are never used in matching, and every result is explainable.",
  },
  {
    q: "Is candidate data shared between employers?",
    a: "No. Applications are private to the employer they were submitted to. A candidate only becomes discoverable by other employers if they separately and explicitly opt in — and they can withdraw at any time.",
  },
  {
    q: "Is this legal or compliance advice?",
    a: "No. The platform includes privacy and fair-hiring safeguards, but employment and privacy laws vary by jurisdiction and must be verified independently.",
  },
];

export const SEEKER_FAQS = [
  {
    q: "Does it cost anything to look for work?",
    a: "No. Creating a profile, applying and answering employers' questions is free, always. Employers pay for the hiring tools; job seekers never do.",
  },
  {
    q: "Who can see my profile?",
    a: "Only the employers you apply to see your application. Your profile becomes discoverable by other employers only if you switch that on, and you can pause or turn it off at any time.",
  },
  {
    q: "Why would an employer ask me a question?",
    a: "If one detail is missing — say, whether you can work Saturday evenings — you get one short question about it instead of being passed over. You choose how often you can be asked.",
  },
  {
    q: "Am I rejected automatically if I don't match?",
    a: "No. Matchbase explains how you fit a role, but people at the employer make every decision. Missing information is never treated as a “no”.",
  },
  {
    q: "Can I sign up with Google or Apple?",
    a: "Yes. Continue with Google or Apple and we'll fill in what they share. If anything is missing, we'll ask you for just that.",
  },
];

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="mx-auto max-w-3xl divide-y divide-border rounded-xl border border-border bg-surface">
      {items.map((f) => (
        <details key={f.q} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-ring">
            <span className="flex items-center gap-2">
              <CircleHelp className="size-4 text-muted-foreground" aria-hidden />
              {f.q}
            </span>
            <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function FinalCta({ primaryLabel = "Get Started" }: { primaryLabel?: string }) {
  return (
    <section className="px-4 pb-24 sm:px-6">
      <div className="mx-auto max-w-7xl overflow-hidden rounded-2xl bg-sidebar px-6 py-14 text-center sm:px-12">
        <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">From thousands of applications to an actionable shortlist.</h2>
        <p className="mx-auto mt-4 max-w-xl text-sidebar-muted">Explore the full product with realistic, fictional demo data — no setup or credit card required.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/employers/signup">{primaryLabel}</Link>
          </Button>
          <Button asChild size="lg" variant="secondary" className="border-sidebar-border bg-transparent text-white hover:bg-sidebar-accent">
            <Link href="/employers/login?demo=1">Explore the demo</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

export function BenefitList({ items, tone = "primary" }: { items: { title: string; body: string }[]; tone?: "primary" | "intelligence" }) {
  return (
    <ul className="space-y-4">
      {items.map((b) => (
        <li key={b.title} className="flex gap-3">
          <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full", tone === "primary" ? "bg-primary-soft text-primary" : "bg-intelligence-soft text-intelligence")}>
            <Check className="size-3.5" aria-hidden />
          </span>
          <div>
            <p className="text-[15px] font-medium">{b.title}</p>
            <p className="text-sm text-muted-foreground">{b.body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export const EMPLOYER_BENEFITS = [
  { title: "Know who meets your essentials", body: "Instantly separate confirmed matches, missing information, and candidates needing review." },
  { title: "Stop chasing details by hand", body: "Autopilot asks candidates targeted questions and updates the shortlist when they answer." },
  { title: "See which requirements restrict your pool", body: "Find out how many strong applicants a single criterion is excluding." },
  { title: "Move from shortlist to interview", body: "Track stages, notes and feedback, and schedule interviews candidates can confirm." },
];

export function SeekerHowItWorks() {
  const steps = [
    { icon: UserRoundPlus, title: "Create one free profile", body: "Sign up with Google, Apple or your email. Add your skills, licences and experience once." },
    { icon: CalendarClock, title: "Say when and how you want to work", body: "Set your available days and hours, pay expectations, location and arrangement." },
    { icon: Search, title: "See why each job fits", body: "Every role shows how it lines up with your hours, pay and location — side by side." },
    { icon: Send, title: "Apply in minutes", body: "Short, relevant forms on your phone. If something's unclear, you get one simple question." },
  ];
  return (
    <ol className="grid gap-6 md:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} className="relative rounded-xl border border-border bg-surface p-6">
          <span className="text-xs font-semibold text-muted-foreground">Step {i + 1}</span>
          <s.icon className="mt-3 size-6 text-intelligence" aria-hidden />
          <h3 className="mt-3 text-base font-semibold">{s.title}</h3>
          <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

export const CANDIDATE_BENEFITS = [
  { title: "Apply in minutes, on your phone", body: "Short, relevant forms — no account required to apply." },
  { title: "See why a job fits you", body: "Pay, hours, location and arrangement compared with your own preferences." },
  { title: "Only relevant questions", body: "If something's unclear, you get one specific question — never repeated or intrusive ones." },
  { title: "You control your data", body: "Applications stay private. Marketplace visibility is opt-in and can be paused or withdrawn anytime." },
];
