import type { Candidate, ExperienceEntry, QualificationFact, SkillOffer } from "@/lib/domain/types";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { passportCounts } from "@/lib/profile/verification-centre";

/** Explains what has actually been confirmed. It is not a trust score. */
export function WorkPassportSummary({
  experience,
  qualifications,
  skills,
  skillOffers,
  identity,
}: {
  experience: readonly ExperienceEntry[];
  qualifications: readonly QualificationFact[];
  skills: readonly string[];
  skillOffers?: readonly SkillOffer[];
  identity?: Candidate["identityVerification"];
}) {
  const counts = passportCounts({ experience, qualifications, skills, skillOffers, identity });
  const identityVerified = identityIsVerified(identity);
  const employment = counts.employment;
  return (
    <section className="rounded-xl border border-border bg-surface p-4 text-sm">
      <h2 className="font-medium">Verified work</h2>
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
        <div>
          <dt className="text-xs text-muted-foreground">Qualifications</dt>
          <dd>
            {counts.qualificationsVerified} issuer verified · {counts.qualificationsUploaded} evidence uploaded · {Math.max(0, counts.qualificationRecords - counts.qualificationsVerified - counts.qualificationsUploaded - counts.qualificationsExpired)} candidate-provided
            {counts.qualificationsExpired ? ` · ${counts.qualificationsExpired} expired` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Skills</dt>
          <dd>
            {counts.skillsConfirmed} employer-confirmed · {counts.skillsSupported} supported by verified employment · {counts.skillsDeclared} candidate-declared
          </dd>
        </div>
      </dl>
    </section>
  );
}
