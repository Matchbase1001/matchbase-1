import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section, FeatureGrid, CORE_FEATURES } from "@/components/marketing/sections";
import { AudienceCta, CoveragePreview, WorkforceFaq, WorkforceFeatures } from "@/components/marketing/workforce-story";
import { dataMode } from "@/server/db/mode";

export const metadata: Metadata = {
  title: "Matchbase for employers | Hire for the hours you need",
  description: "Explore explainable candidate matching and hiring for Australian flexible teams, with connected coverage planning and native payroll in development.",
};

export default function EmployerHomePage() {
  const employerSignupClosed = dataMode() === "supabase";
  return (
    <>
      <section className="border-b border-border">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <p className="text-sm font-semibold text-primary">For Australian shift-based employers</p>
            <h1 className="mt-4 text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl lg:text-6xl">Hire for the hours your team needs.</h1>
            <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
              Find people whose skills and availability fit your business. Keep applications, interviews and hiring decisions together, with a clear path toward managing and paying your team.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/employers/login">
                  Employer sign in <ArrowRight aria-hidden />
                </Link>
              </Button>
              {employerSignupClosed ? null : (
                <Button asChild size="lg" variant="secondary">
                  <Link href="/employers/signup">Create an employer account</Link>
                </Button>
              )}
            </div>
            <p className="mt-5 text-sm text-muted-foreground">Hiring demo available. Complete automatic rostering and live payroll are in development.</p>
          </div>
          <CoveragePreview />
        </div>
      </section>
      <Section
        eyebrow="Start with hiring"
        title="Fewer scattered steps. Clearer decisions."
        description="Explore the existing recruitment tools in the demo. You remain in control of who progresses and who joins."
      >
        <FeatureGrid features={CORE_FEATURES.filter((f) => f.title !== "Privacy by design")} />
      </Section>
      <WorkforceFeatures />
      <WorkforceFaq />
      <AudienceCta />
    </>
  );
}
