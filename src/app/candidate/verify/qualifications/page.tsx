import type { Metadata } from "next";
import Link from "next/link";
import { AddQualification } from "@/components/verification/add-qualification";
import { Badge } from "@/components/ui/badge";
import { qualificationKey } from "@/lib/profile/qualification-methods";
import { QUALIFICATION_STATUS_LABEL, qualificationCentreStatus } from "@/lib/profile/verification-centre";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Verify qualifications" };

export default async function QualificationsPage() {
  const { candidate } = await requireCandidate();
  return (
    <section className="mx-auto max-w-xl space-y-4">
      <Link href="/candidate/verify" className="text-sm text-primary hover:underline">
        Verification overview
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Verify qualifications</h1>
      <p className="text-sm text-muted-foreground">Choose one credential. An upload is kept as evidence. It is not marked verified unless an issuer or official record confirms it.</p>
      <ul className="space-y-3">
        {candidate.qualifications.map((item) => {
          const status = item.source === "verified" ? "Issuer verified" : QUALIFICATION_STATUS_LABEL[qualificationCentreStatus(item)];
          return (
            <li key={qualificationKey(item)}>
              <Link href={`/candidate/verify/qualifications/${encodeURIComponent(qualificationKey(item))}`} className="block rounded-xl border border-border bg-surface p-4 hover:border-border-strong">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{item.name}</span>
                  <Badge tone={item.source === "verified" ? "positive" : "outline"}>{status}</Badge>
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">{item.issuer || "Issuer not added"}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {(candidate.education ?? []).length ? (
        <p className="text-sm text-muted-foreground">Education on your profile is candidate-provided. Add it here as a credential if you want to start a check.</p>
      ) : null}
      <AddQualification existing={candidate.qualifications} />
    </section>
  );
}
