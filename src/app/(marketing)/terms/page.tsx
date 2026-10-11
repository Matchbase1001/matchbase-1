import type { Metadata } from "next";
import { brand } from "@/config/brand";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <p className="rounded-md border border-dashed border-warning-fg/40 bg-warning-bg px-3 py-2 text-sm text-warning-fg">
        Placeholder terms for product development. Not legal advice and not reviewed by a lawyer.
      </p>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-navy">Terms of service (draft)</h1>
      <div className="mt-6 space-y-5 text-[15px] leading-relaxed text-muted-foreground [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground">
        <h2>Decision-making</h2>
        <p>
          {brand.name} provides recommendations and automation to support recruitment. Employers remain responsible for all hiring decisions and for complying with employment, anti-discrimination and
          privacy laws in their jurisdictions.
        </p>
        <h2>Acceptable use</h2>
        <p>
          Employers must not configure criteria that discriminate on protected characteristics, must use candidate data only for the recruitment purpose it was provided for, and must not send
          unsolicited bulk invitations.
        </p>
        <h2>Workforce planning estimates</h2>
        <p>Labour cost and coverage estimates exclude award, penalty and overtime rules unless explicitly configured and must be verified independently.</p>
        <h2>Demo environment</h2>
        <p>The demonstration environment contains fictional data only. Simulated activity is labelled as such.</p>
      </div>
    </article>
  );
}
