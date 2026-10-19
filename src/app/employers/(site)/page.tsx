import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductPreview } from "@/components/marketing/product-preview";
import { BenefitList, EMPLOYER_BENEFITS, EMPLOYER_FAQS, Faq, FeatureGrid, FinalCta, HowItWorks, PricingTable, Section, WorkflowIllustration } from "@/components/marketing/sections";
import { brand } from "@/config/brand";

export const metadata: Metadata = { title: { absolute: "Matchbase for employers" } };

export default function EmployerHomePage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-border">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_0%,var(--primary-soft),transparent_70%)]" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1fr_1.15fr] lg:items-center lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-intelligence/30 bg-intelligence-soft px-3 py-1 text-xs font-medium text-intelligence-text">
              <Sparkles className="size-3.5" aria-hidden /> Recruitment intelligence for employers
            </p>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-navy sm:text-5xl lg:text-[56px] lg:leading-[1.05]">{brand.tagline}</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">{brand.description}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/employers/signup">
                  Create an employer account <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/employers/login?demo=1">Explore the demo</Link>
              </Button>
            </div>
            <ul className="mt-8 flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:gap-6">
              {["Works with your existing job boards", "Explainable, human-reviewed", "Free plan available"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <CircleCheck className="size-4 text-intelligence" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>
          <ProductPreview />
        </div>
      </section>

      <section className="border-b border-border bg-surface">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-14 sm:px-6 md:grid-cols-3">
          {[
            { k: "Screen", t: "Essentials first, evidence always", d: "Hard requirements are checked deterministically. Unknown information triggers a question — not a rejection." },
            { k: "Clarify", t: "Questions that unblock decisions", d: "Candidates are asked only for the specific detail that prevents a confident match." },
            { k: "Plan", t: "Test a requirement before you change it", d: "The simulator shows who would newly meet your essentials, and which single requirement is restricting the pool." },
          ].map((v) => (
            <div key={v.k}>
              <p className="text-sm font-semibold text-primary">{v.k}</p>
              <p className="mt-1 text-lg font-semibold text-navy">{v.t}</p>
              <p className="mt-2 text-sm text-muted-foreground">{v.d}</p>
            </div>
          ))}
        </div>
      </section>

      <Section id="how" eyebrow="How it works" title="Four steps to an actionable shortlist" description="Define what you need, collect applications anywhere, and let the platform screen and clarify before you review.">
        <HowItWorks />
      </Section>

      <Section eyebrow="Core features" title="Everything between “applications received” and “interview booked”" tone="surface">
        <FeatureGrid />
      </Section>

      <Section eyebrow="For your team" title="An actionable shortlist, not a pile of resumes">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <BenefitList items={[...EMPLOYER_BENEFITS, { title: "Your data stays yours", body: "Strict tenant isolation, role-based access and an audit trail for sensitive actions." }]} />
          <ProductPreview />
        </div>
      </Section>

      <Section eyebrow="The workflow" title="Automate the busywork. Keep people in charge." tone="navy">
        <WorkflowIllustration />
      </Section>

      <Section id="pricing" eyebrow="Pricing" title="Start free. Scale when you're ready.">
        <PricingTable />
      </Section>

      <Section eyebrow="FAQ" title="Questions, answered" tone="surface">
        <Faq items={EMPLOYER_FAQS} />
      </Section>

      <div className="pt-20 sm:pt-24">
        <FinalCta primaryLabel="Create an employer account" />
      </div>
    </>
  );
}
