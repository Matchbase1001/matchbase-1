import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/page-hero";
import { FeatureGrid, FinalCta, Section, WorkflowIllustration } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Features" };

const DETAIL = [
  {
    title: "Stage 1 — essential requirements",
    points: [
      "Work authorisation, licences, registrations, mandatory shifts",
      "Outcomes: meets, does not meet, insufficient information, needs review",
      "Unknown information is never treated as failure",
    ],
  },
  {
    title: "Stage 2 — weighted preferences",
    points: ["Only the criteria you select, with weights you control", "Coverage shown alongside the score so gaps are visible", "Compromises surfaced (e.g. “covers 4 of 5 preferred shifts”)"],
  },
  {
    title: "Evidence & provenance",
    points: [
      "Self-reported, extracted, candidate-confirmed, evidence uploaded, employer-confirmed",
      "Nothing is labelled “verified” without a real verification process",
      "Expiry dates tracked for licences and certificates",
    ],
  },
  { title: "Human oversight", points: ["No autonomous rejection — a person decides", "Documented overrides with reasons", "Full stage history and audit trail"] },
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero
        eyebrow="Features"
        title="Recruitment intelligence you can explain"
        description="Every recommendation comes with the requirements met, the evidence behind it, and the information still missing."
      />
      <Section eyebrow="Platform" title="One workflow, end to end">
        <FeatureGrid />
      </Section>
      <Section eyebrow="Matching engine" title="Transparent by design" tone="surface">
        <div className="grid gap-4 md:grid-cols-2">
          {DETAIL.map((d) => (
            <div key={d.title} className="rounded-xl border border-border bg-background p-6">
              <h3 className="text-base font-semibold">{d.title}</h3>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                {d.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>
      <Section eyebrow="Workflow" title="Where automation helps — and where people decide" tone="navy">
        <WorkflowIllustration />
      </Section>
      <div className="pt-20">
        <FinalCta />
      </div>
    </>
  );
}
