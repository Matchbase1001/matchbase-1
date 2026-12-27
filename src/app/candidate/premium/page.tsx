import type { Metadata } from "next";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPremiumMoney, premiumAnnualSavingCents, PREMIUM_PRICES } from "@/lib/premium/pricing";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";

export const metadata: Metadata = { title: "Matchbase Premium" };

const SECTIONS = [
  { id: "discover", title: "Discover opportunities", href: "/candidate/premium/discover", body: "Filter by pay, industry, arrangement, and recency, then save the search. Recommendations say why they appeared and skip jobs you dismiss." },
  { id: "match", title: "Understand your competitiveness", href: "/candidate/jobs", body: "Each job can show a documented match score across skills, experience, qualifications, location, pay, and preferences. A written explanation is added only when an AI provider is configured, and it cannot change the percentage." },
  { id: "applications", title: "Resume builder", href: "/candidate/premium/resume", body: "Edit a resume from the profile you already keep, keep versions, and make a separate copy for one job. Your edited resume is never replaced silently." },
  { id: "interviews", title: "Prepare for interviews", href: "/candidate/premium/interview", body: "Practice questions drawn from the job’s own requirements. Feedback comments on what you wrote. It does not judge personality or promise an outcome." },
  { id: "career", title: "Develop your career", href: "/candidate/premium/career", body: "See next titles only when your saved roles match a documented pathway. No training provider is recommended." },
  { id: "alerts", title: "Stay ahead with intelligent alerts", href: "/candidate/premium/alerts", body: "Alerts are for published jobs, not shifts. You choose the industry, title, location, pay, and how often to be notified, and you can pause them." },
];

export default async function PremiumPage() {
  const { user } = await requireCandidate();
  const premium = await hasPremium(user.id);
  return (
    <div className="space-y-12">
      <section className="rounded-3xl border border-card-border bg-surface shadow-card px-6 py-10 sm:px-10">
        <p className="flex items-center gap-2 text-sm font-semibold text-primary"><Sparkles className="size-4" aria-hidden /> Matchbase Premium</p>
        <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Your next opportunity deserves more.</h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">Unlock smarter job matching, personalised career insights and powerful tools designed to help you stand out, apply with confidence and move your career forward.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button asChild><Link href={premium ? "/candidate/premium/billing" : "/candidate/premium/checkout"}>{premium ? "Manage Premium" : "Join Premium"}</Link></Button>
          <Button asChild variant="secondary"><Link href="#features">Explore features</Link></Button>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">{PREMIUM_PRICES.month.label}/month or {PREMIUM_PRICES.year.label}/year. Annual saves {formatPremiumMoney(premiumAnnualSavingCents())}.</p>
      </section>

      <section id="features" className="space-y-4">
        <h2 className="text-xl font-semibold">What you are paying for</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {SECTIONS.map((section) => (
            <Link key={section.id} id={section.id} href={section.href} className="rounded-xl border border-border bg-surface p-5 hover:border-primary/40">
              <h3 className="font-semibold">{section.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{section.body}</p>
              <p className="mt-3 text-sm font-medium text-primary">Open</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="font-semibold">Free and Premium</h2>
        <ul className="mt-3 space-y-2 text-sm">
          <li>Free keeps job search, basic recommendations, applications, and your profile.</li>
          <li>Premium adds the match breakdown, saved advanced searches, resume versions, tailored copies, cover letters, interview practice, career pathways, published-pay comparison, and job alerts.</li>
          <li>Nothing you can do today on the free plan is removed.</li>
        </ul>
      </section>

      <section className="rounded-2xl bg-navy px-6 py-8 text-navy-foreground">
        <h2 className="text-2xl font-semibold">Join Premium</h2>
        <p className="mt-2 max-w-xl text-sm text-white/80">Billing is {PREMIUM_PRICES.month.label} each month or {PREMIUM_PRICES.year.label} each year, renewing until you cancel. Cancel from billing and you keep access until the period ends.</p>
        <Button asChild className="mt-5 bg-white text-navy hover:bg-white/90"><Link href="/candidate/premium/checkout">Continue to checkout</Link></Button>
      </section>
    </div>
  );
}
