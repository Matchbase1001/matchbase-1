import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/page-hero";
import { EMPLOYER_FAQS, Faq, PricingTable, Section } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title="Simple plans that grow with your hiring"
        description="Pay for the hiring you do. Job seekers never pay to apply or build a profile, and we never sell candidate contact details."
        primary={null}
        secondary={null}
      />
      <Section title="Plans" className="pt-12">
        <PricingTable />
      </Section>
      <Section eyebrow="Questions" title="Frequently asked" tone="surface">
        <Faq items={EMPLOYER_FAQS} />
      </Section>
    </>
  );
}
