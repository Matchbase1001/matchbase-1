import type { Candidate, ExperienceEntry } from "@/lib/domain/types";
import { identityIsVerified } from "@/lib/profile/identity-outcome";

/** Explains what has actually been confirmed. It is not a trust score. */
export function WorkPassportSummary({
  identity,
}: {
  experience: readonly ExperienceEntry[];
  identity?: Candidate["identityVerification"];
}) {
  const identityVerified = identityIsVerified(identity);
  return (
    <section className="rounded-xl border border-border bg-surface p-4 text-sm">
      <h2 className="font-medium">Identity</h2>
      <p className="mt-1 text-muted-foreground">Identity verification lets employers know this is a real user. It is not required to apply.</p>
      <p className="mt-3">{identityVerified ? "Identity verified. The document and any biometric image are not shown." : identity?.status === "processing" ? "Waiting on the identity provider." : "Not verified. Account email is not an identity check."}</p>
    </section>
  );
}
