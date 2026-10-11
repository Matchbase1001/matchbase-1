import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/page-hero";
import { BenefitList, EMPLOYER_BENEFITS, FinalCta, HowItWorks, Section } from "@/components/marketing/sections";
import { ProductPreview } from "@/components/marketing/product-preview";

export const metadata: Metadata = { title: "For employers" };

export default function ForEmployersPage() {
  return (
    <>
      <PageHero
        eyebrow="For employers"
        title="Hire with clarity, not guesswork"
        description="See who meets your essentials, what's missing, and how changing a requirement would change your pool — before you spend hours reading resumes."
      />
      <Section title="What changes for your team">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <BenefitList items={[...EMPLOYER_BENEFITS, { title: "Your data stays yours", body: "Strict tenant isolation, role-based access and an audit trail for sensitive actions." }]} />
          <ProductPreview />
        </div>
      </Section>
      <Section eyebrow="How it works" title="Four steps to an actionable shortlist" tone="surface">
        <HowItWorks />
      </Section>
      <div className="pt-20">
        <FinalCta />
      </div>
    </>
  );
}
