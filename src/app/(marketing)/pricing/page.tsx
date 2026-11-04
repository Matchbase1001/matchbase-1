import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, Layers, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EMPLOYER_FAQS, Faq, PricingTable, Section } from "@/components/marketing/sections";

export const metadata: Metadata = {
  title: "Pricing | Matchbase Hiring and Teams",
  description: "Choose Hiring, Teams, or both. Product access is separate from plan tiers, seat limits and individual permissions.",
};

const ACCESS = [
  {
    icon: BriefcaseBusiness,
    title: "Hiring only",
    body: "Vacancies, candidates, applications, clarifications, interviews, offers and hiring messages. No requirement to enable workforce tools.",
    href: "/employers/signup?product=hiring",
    cta: "Get started with Hiring",
  },
  {
    icon: UsersRound,
    title: "Teams only",
    body: "Employee invitations, onboarding, schedules, time, leave, payroll preparation and team messages. No vacancy required.",
    href: "/employers/signup?product=teams",
    cta: "Get started with Teams",
  },
  {
    icon: Layers,
    title: "Hiring + Teams",
    body: "Both products on one organisation, with connected hire → onboarding when authorised. Members only see products their permissions allow.",
    href: "/employers/signup?product=both",
    cta: "Get started with both",
  },
];

export default function PlatformPricingPage() {
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-20">
          <p className="text-sm font-semibold text-primary">Pricing</p>
          <h1 className="mt-4 max-w-3xl text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl">
            Product access and plan tiers, kept separate.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Organisations enable Hiring, Teams, or both. Plan tiers still control seats and feature depth inside those products. Individual permissions decide who can act.
          </p>
          <p className="mt-4 max-w-2xl text-sm text-muted-foreground">
            Commercial SKU mapping for Hiring-only and Teams-only billing is configurable and not silently remapped for existing subscriptions. Prices below illustrate current plan configuration — they are not a live charge from this page.
          </p>
        </div>
      </section>
      <Section eyebrow="Product access" title="Choose what your organisation needs." description="Buying both products never grants every member both. Recruiters do not receive payroll by default; Teams managers do not receive the candidate pool by default.">
        <div className="grid gap-6 lg:grid-cols-3">
          {ACCESS.map(({ icon: Icon, title, body, href, cta }) => (
            <article key={title} className="flex flex-col rounded-xl border border-border bg-surface p-6">
              <Icon aria-hidden className="size-6 text-primary" />
              <h3 className="mt-4 text-lg font-semibold">{title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
              <Button asChild className="mt-6" variant="secondary">
                <Link href={href}>
                  {cta} <ArrowRight aria-hidden />
                </Link>
              </Button>
            </article>
          ))}
        </div>
      </Section>
      <Section eyebrow="Plan tiers" title="Existing hiring plans" description="Seat and usage limits follow the configured plan. Job seekers never pay to apply or build a profile.">
        <PricingTable />
      </Section>
      <Section eyebrow="Questions" title="Frequently asked" tone="surface">
        <Faq items={EMPLOYER_FAQS} />
      </Section>
    </>
  );
}
