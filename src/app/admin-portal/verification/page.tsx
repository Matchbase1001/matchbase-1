import type { Metadata } from "next";
import Link from "next/link";
import { EvidenceReviewForm } from "@/components/admin-portal/actions";
import { EmptyState } from "@/components/ui/misc";
import { PortalHeading } from "@/components/admin-portal/bits";
import { verificationStatus } from "@/lib/abn/legitimacy";
import { businessStatusLabel, identityLabel, pendingEmploymentEvidence } from "@/lib/admin-portal/view";
import { VERIFICATION_LABEL, verificationStatus as employmentStatus } from "@/lib/profile/passport";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Verification · Admin portal" };

export default async function VerificationPage() {
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const businesses = state.organisations
    .filter((org) => verificationStatus(org) === "pending_review" || verificationStatus(org) === "restricted" || verificationStatus(org) === "abn_validated")
    .sort((a, b) => a.name.localeCompare(b.name));
  const evidence = pendingEmploymentEvidence(state.candidates);
  const identities = state.candidates.filter((candidate) => candidate.identityVerification && candidate.identityVerification.status !== "draft");

  return (
    <div className="space-y-8">
      <PortalHeading title="Verification" description="Existing business, identity, and employment-evidence records. Identity is verified only when a provider has already recorded a pass. Reviewing a file does not mark a role employer-verified." />
      <section>
        <h2 className="mb-2 text-sm font-semibold">Businesses</h2>
        {businesses.length === 0 ? <EmptyState title="No businesses waiting" description="Pending, restricted, and ABN-checked organisations appear here." /> : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {businesses.map((org) => (
              <li key={org.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <Link href={`/admin-portal/employers/${org.id}`} className="font-medium text-primary hover:underline">{org.name}</Link>
                <span className="text-muted-foreground">{businessStatusLabel(org)}{org.verification?.checkedAbn ? ` · ABN ${org.verification.checkedAbn}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Candidate identity</h2>
        {identities.length === 0 ? <EmptyState title="No identity checks stored" description="A candidate identity check appears here after one is recorded. Nothing is marked verified from this screen." /> : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {identities.map((candidate) => (
              <li key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <Link href={`/admin-portal/candidates/${candidate.id}`} className="font-medium text-primary hover:underline">{candidate.fullName}</Link>
                <span className="text-muted-foreground">{identityLabel(candidate)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Employment evidence</h2>
        {evidence.length === 0 ? <EmptyState title="No files waiting" description="Uploaded employment evidence that is still pending appears here." /> : (
          <ul className="space-y-4">
            {evidence.map(({ candidate, entry }) => (
              <li key={entry.id} className="rounded-xl border border-border bg-surface p-4 text-sm">
                <p className="font-medium">{entry.title} · {entry.employer}</p>
                <p className="text-muted-foreground">
                  <Link href={`/admin-portal/candidates/${candidate.id}`} className="text-primary hover:underline">{candidate.fullName}</Link>
                  {" · "}{VERIFICATION_LABEL[employmentStatus(entry)]}
                  {entry.verification?.evidence?.fileName ? ` · ${entry.verification.evidence.fileName}` : ""}
                </p>
                <EvidenceReviewForm candidateId={candidate.id} experienceId={entry.id} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
