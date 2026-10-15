import "server-only";
import type { Application, ApplicationDocument, Candidate } from "@/lib/domain/types";

export interface ApplicantResume {
  doc: ApplicationDocument;
  /** Sent with the application, or the newer one on the person's Matchbase profile. */
  source: "application" | "profile";
  /** Seeded demo records describe a file that was never stored. */
  stored: boolean;
}

/**
 * The newest resume an employer may see for an application: the one attached when they applied,
 * or a newer one they've since uploaded to their profile. Only files in the expected private
 * storage area count, so a tampered record can't point at someone else's file.
 */
export function resumeFor(app: Application, candidate: Candidate): ApplicantResume | null {
  const options: ApplicantResume[] = [];
  for (const doc of app.documents) {
    if (doc.kind !== "resume") continue;
    if (doc.storageKey.startsWith(`${app.orgId}/`)) options.push({ doc, source: "application", stored: true });
    else if (doc.storageKey.startsWith("demo/")) options.push({ doc, source: "application", stored: false });
  }
  const profile = candidate.resume;
  if (profile && !candidate.applicantOnly && profile.storageKey.startsWith(`${candidate.id}/`)) options.push({ doc: profile, source: "profile", stored: true });
  return options.sort((a, b) => b.doc.uploadedAt.localeCompare(a.doc.uploadedAt))[0] ?? null;
}
