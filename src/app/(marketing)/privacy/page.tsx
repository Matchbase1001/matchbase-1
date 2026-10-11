import type { Metadata } from "next";
import { brand } from "@/config/brand";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <p className="rounded-md border border-dashed border-warning-fg/40 bg-warning-bg px-3 py-2 text-sm text-warning-fg">
        Placeholder policy for product development. It has not been reviewed by a lawyer and must be replaced before launch.
      </p>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-navy">Privacy overview</h1>
      <div className="mt-6 space-y-6 text-[15px] leading-relaxed text-muted-foreground [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground">
        <p>{brand.name} helps employers screen applications and helps candidates find suitable work. This overview describes how the product is designed to handle personal information.</p>
        <h2>Applications are private to the employer</h2>
        <p>When you apply for a job, your application is shared only with that employer. It does not make you visible to any other employer.</p>
        <h2>Marketplace visibility is opt-in</h2>
        <p>
          You can separately choose to make a reusable profile discoverable. Employers see a privacy-preserving preview without contact details unless you accept their invitation. You can pause or
          withdraw at any time; every change is recorded in your consent history.
        </p>
        <h2>What matching uses</h2>
        <p>
          Matching uses only the job-related criteria an employer configures, such as availability, qualifications and pay expectations. It does not use photographs, names or protected
          characteristics, and does not infer personal traits.
        </p>
        <h2>Your rights</h2>
        <p>From your privacy settings you can download your data, correct inaccurate information, withdraw consent and request account deletion.</p>
        <h2>AI and automation</h2>
        <p>Recommendations are produced by a transparent rules engine and are always reviewed by people. Customer candidate data is not used to train models without appropriate authorisation.</p>
        <h2>Contact</h2>
        <p>{brand.supportEmail}</p>
      </div>
    </article>
  );
}
