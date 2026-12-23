import type { Metadata } from "next";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPremiumMoney, premiumAnnualSavingCents, PREMIUM_PRICES } from "@/lib/premium/pricing";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";

export const metadata: Metadata = { title: "Matchbase Premium" };

const SECTIONS = [
  { id: "matches", title: "Jobs that match your skillset", href: "/candidate/premium/matches", body: "Premium looks at your skills, employment history, and experience, then targets jobs that match them." },
  { id: "resume", title: "Resume Builder", href: "/candidate/premium/resume", body: "AI reads the resume you uploaded and critiques it against a job description and position. Your resume stays open beside the advice." },
  { id: "letters", title: "Cover letter generator", href: "/candidate/premium/letters", body: "Generate a cover letter from your resume with the job description in mind, then edit, copy, and paste it into the application." },
  { id: "interviews", title: "Interview practice", href: "/candidate/interview", body: "After you apply, practise a realistic interview for that job. Every candidate gets 3 free practices per day. After that, Premium is required." },
];

export default async function PremiumPage() {
  const { user } = await requireCandidate();
  const premium = await hasPremium(user.id);
  return (
    <div className="space-y-12">
      <section className="rounded-2xl border border-border bg-surface px-6 py-10 sm:px-10">
        <p className="flex items-center gap-2 text-sm font-semibold text-primary"><Sparkles className="size-4" aria-hidden /> Matchbase Premium</p>
        <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Apply with a clearer match, a sharper resume, and a practised interview.</h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">Matchbase Premium is a paid toolkit for job seekers and employees. It targets jobs that fit your skillset, critiques the resume you uploaded, writes a cover letter for that job, and opens more interview practice after the daily free limit.</p>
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
          <li>Free keeps job search, Find work, applications, your profile, your uploaded resume, and 3 interview practices per day.</li>
          <li>Premium adds skillset job targeting, Resume Builder critique, cover letter generation, and interview practice after the daily free limit.</li>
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
