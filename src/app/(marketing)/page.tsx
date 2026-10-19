import Link from "next/link";
import { ArrowRight, Check, CircleCheck, Clock, Eye, EyeOff, Lock, MapPin, MessageSquareText, Sparkles, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BenefitList, CANDIDATE_BENEFITS, Faq, SEEKER_FAQS, SeekerHowItWorks, Section } from "@/components/marketing/sections";

/** The main site is for job seekers. Everything for employers lives on the employer site (/employers). */
export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-border">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_0%,var(--intelligence-soft),transparent_70%)]" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1fr_1fr] lg:items-center lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-intelligence/30 bg-intelligence-soft px-3 py-1 text-xs font-medium text-intelligence-text">
              <Sparkles className="size-3.5" aria-hidden /> Free for job seekers
            </p>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-navy sm:text-5xl lg:text-[56px] lg:leading-[1.05]">Where your next chapter begins.</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">
              Build your profile, define what matters to you, and discover jobs that match your skills, preferences, and goals — with clear insights into why each role fits.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/signup">
                  Create a free profile <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/login?demo=1">Try the demo</Link>
              </Button>
            </div>
            <ul className="mt-8 flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:gap-6">
              {["Sign up with Google or Apple", "Apply from your phone", "Private by default"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <CircleCheck className="size-4 text-intelligence" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>
          <JobFitPreview />
        </div>
      </section>

      <Section id="how-it-works" eyebrow="How it works" title="From profile to interview, on your terms">
        <SeekerHowItWorks />
      </Section>

      <Section id="why" eyebrow="Why Matchbase" title="Relevant jobs, clear reasons, no guesswork" tone="surface">
        <div className="mx-auto max-w-2xl">
          <BenefitList items={CANDIDATE_BENEFITS} tone="intelligence" />
        </div>
      </Section>

      <Section id="privacy" eyebrow="Your privacy" title="Your information, your choice">
        <div className="grid gap-4 md:grid-cols-4">
          {[
            { icon: Lock, t: "Private by default", d: "Applying to one employer never makes you visible to others." },
            { icon: Eye, t: "Opt in to discovery", d: "Choose to be discoverable by employers — with a privacy-preserving preview." },
            { icon: EyeOff, t: "Pause or hide", d: "Pause discovery, or hide from specific employers, anytime." },
            { icon: MessageSquareText, t: "Control contact", d: "Set how often you can be asked questions, or opt out." },
          ].map((x) => (
            <div key={x.t} className="rounded-xl border border-border bg-surface p-6">
              <x.icon className="size-5 text-intelligence" aria-hidden />
              <h3 className="mt-3 font-semibold">{x.t}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{x.d}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="faq" eyebrow="Questions" title="Questions, answered" tone="surface">
        <Faq items={SEEKER_FAQS} />
      </Section>

      <section className="px-4 py-20 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-7xl overflow-hidden rounded-2xl bg-sidebar px-6 py-14 text-center sm:px-12">
          <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Your next job should fit around your life.</h2>
          <p className="mx-auto mt-4 max-w-xl text-sidebar-muted">Create a free profile in a couple of minutes — or sign up with Google or Apple.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/signup">Create a free profile</Link>
            </Button>
            <Button asChild size="lg" variant="secondary" className="border-sidebar-border bg-transparent text-white hover:bg-sidebar-accent">
              <Link href="/login">Log in</Link>
            </Button>
          </div>
          <p className="mt-8 text-sm text-sidebar-muted">
            Hiring?{" "}
            <Link href="/employers" className="font-medium text-white underline-offset-4 hover:underline">
              Visit the employer site
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}

/** Illustration: how a job lines up with the person's own preferences. Fictional example. */
function JobFitPreview() {
  const rows = [
    { icon: Clock, label: "Hours", value: "Sat & Sun, 9 AM – 5 PM", note: "Matches your weekends" },
    { icon: Wallet, label: "Pay", value: "$32 an hour", note: "Above your $30 minimum" },
    { icon: MapPin, label: "Location", value: "Pitt Street, Sydney", note: "4 km from you" },
  ];
  return (
    <div className="relative" aria-label="Example of how a job fits your preferences" role="img">
      <div className="rounded-2xl border border-border bg-surface p-6 shadow-[0_24px_60px_-28px_rgba(10,40,100,0.35)]">
        <p className="text-xs font-medium text-muted-foreground">Recommended for you</p>
        <p className="mt-1 text-lg font-semibold text-navy">Retail Team Member</p>
        <p className="text-sm text-muted-foreground">Northwind Collective · Casual</p>
        <ul className="mt-5 space-y-3">
          {rows.map((r) => (
            <li key={r.label} className="flex items-start gap-3 rounded-lg border border-border bg-background p-3">
              <r.icon className="mt-0.5 size-4 text-intelligence" aria-hidden />
              <div className="flex-1">
                <p className="text-sm font-medium">
                  {r.label}: <span className="font-normal">{r.value}</span>
                </p>
                <p className="flex items-center gap-1 text-xs text-intelligence-text">
                  <Check className="size-3.5" aria-hidden /> {r.note}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-4 rounded-lg bg-primary-soft/60 p-3">
          <p className="text-xs font-semibold text-primary">One quick question from the employer</p>
          <p className="mt-1 text-sm">Can you work until 8 PM on Saturdays?</p>
        </div>
      </div>
    </div>
  );
}
