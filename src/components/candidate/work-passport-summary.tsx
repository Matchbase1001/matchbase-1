import type { Candidate, ExperienceEntry } from "@/lib/domain/types";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { passportCounts } from "@/lib/profile/verification-centre";

/** Explains what has actually been confirmed. It is not a trust score. */
export function WorkPassportSummary({
  experience,
  identity,
}: {
  experience: readonly ExperienceEntry[];
  identity?: Candidate["identityVerification"];
}) {
  const counts = passportCounts({ experience, identity });
  const identityVerified = identityIsVerified(identity);
  const employment = counts.employment;
  return (
    <section className="rounded-3xl border border-card-border bg-surface p-5 text-sm shadow-card">
      <h2 className="font-semibold text-navy">Verified work</h2>
      <p className="mt-1 text-muted-foreground">Confirmation applies to a specific record. It does not mean someone will perform well in a new job, and it is not required to apply.</p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Identity</dt>
          <dd>{identityVerified ? "Identity verified. The document and any biometric image are not shown." : identity?.status === "processing" ? "Waiting on the identity provider." : "Not available. Account email is not an identity check."}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Employment</dt>
          <dd>
            {employment.employerVerified} employer-verified · {employment.partial} partly confirmed · {employment.documentsReviewed} documents reviewed · {employment.candidateProvided} candidate-provided
            {employment.awaiting ? ` · ${employment.awaiting} in progress` : ""}
          </dd>
        </div>
      </dl>
    </section>
  );
}
