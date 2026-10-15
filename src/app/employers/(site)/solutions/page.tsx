import type { Metadata } from "next";
import { Briefcase, Code2, GraduationCap, HeartPulse, Factory, ShoppingBag, Truck, UtensilsCrossed } from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";
import { FinalCta, Section } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Solutions" };

const SECTORS = [
  { icon: ShoppingBag, name: "Retail", body: "High-volume seasonal hiring with weekend and late-night roster coverage." },
  { icon: UtensilsCrossed, name: "Hospitality", body: "Licences like RSA and food safety, plus shift patterns that change weekly." },
  { icon: HeartPulse, name: "Healthcare", body: "Professional registrations with expiry tracking and evidence requirements." },
  { icon: Code2, name: "Technology", body: "Skills-based preference scoring, salary alignment and hybrid arrangements." },
  { icon: Truck, name: "Logistics", body: "Night shifts, licences and multi-site staffing coverage." },
  { icon: Briefcase, name: "Administration & professional services", body: "Structured salaried hiring with clear essential vs. preferred criteria." },
  { icon: Factory, name: "Manufacturing", body: "Rotating shifts, safety qualifications and team-based workforce planning." },
  { icon: GraduationCap, name: "Education", body: "Background checks, qualifications and part-time coordination roles." },
];

export default function SolutionsPage() {
  return (
    <>
      <PageHero
        eyebrow="Solutions"
        title="Built for every industry, hourly and salaried"
        description="Nothing is hard-coded to a single sector. Configure requirements, shifts and pay periods to match how you actually hire."
      />
      <Section eyebrow="Industries" title="Same engine, your requirements">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SECTORS.map((s) => (
            <div key={s.name} className="rounded-xl border border-border bg-surface p-6">
              <s.icon className="size-6 text-primary" aria-hidden />
              <h3 className="mt-3 text-base font-semibold">{s.name}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
            </div>
          ))}
        </div>
      </Section>
      <Section eyebrow="Two modes" title="Start with your own applicants. Add the marketplace when it helps." tone="surface">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-border bg-background p-6">
            <p className="text-sm font-semibold text-primary">Mode A</p>
            <h3 className="mt-1 text-lg font-semibold">Recruitment Intelligence SaaS</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Publish a hosted application link, share it on any job board, import existing applicants, and get explainable shortlists — without any marketplace.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background p-6">
            <p className="text-sm font-semibold text-intelligence-text">Mode B</p>
            <h3 className="mt-1 text-lg font-semibold">Two-sided talent marketplace</h3>
            <p className="mt-2 text-sm text-muted-foreground">Search candidates who have explicitly opted in to be discoverable, invite them to apply, and build reusable talent pools.</p>
          </div>
        </div>
      </Section>
      <div className="pt-20">
        <FinalCta />
      </div>
    </>
  );
}
