import type { Metadata } from "next";
import { Eye, EyeOff, Lock, MessageSquareText } from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";
import { BenefitList, CANDIDATE_BENEFITS, Section } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "For candidates" };

export default function ForCandidatesPage() {
  return (
    <>
      <PageHero
        eyebrow="For candidates"
        title="Find work that fits your life"
        description="Build one reusable profile, set your availability and pay expectations, and see exactly why a job is — or isn't — a good fit for you."
        primary={{ href: "/signup?role=candidate", label: "Create a free profile" }}
        secondary={{ href: "/login?demo=1", label: "Try the candidate demo" }}
      />
      <Section title="Designed around you">
        <div className="mx-auto max-w-2xl">
          <BenefitList items={CANDIDATE_BENEFITS} tone="intelligence" />
        </div>
      </Section>
      <Section eyebrow="Privacy" title="Your information, your choice" tone="surface">
        <div className="grid gap-4 md:grid-cols-4">
          {[
            { icon: Lock, t: "Private by default", d: "Applying to one employer never makes you visible to others." },
            { icon: Eye, t: "Opt in to discovery", d: "Choose to be discoverable in the marketplace — with a privacy-preserving preview." },
            { icon: EyeOff, t: "Pause or hide", d: "Pause discovery, or hide from specific employers, anytime." },
            { icon: MessageSquareText, t: "Control contact", d: "Set how often you can be asked clarification questions, or opt out." },
          ].map((x) => (
            <div key={x.t} className="rounded-xl border border-border bg-background p-6">
              <x.icon className="size-5 text-intelligence" aria-hidden />
              <h3 className="mt-3 font-semibold">{x.t}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{x.d}</p>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
