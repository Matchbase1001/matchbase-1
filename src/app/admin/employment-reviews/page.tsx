import type { Metadata } from "next";
import Link from "next/link";
import { EmploymentReviewActions } from "@/components/admin/employment-review-actions";
import { EmptyState } from "@/components/ui/misc";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { loadLiveAdminSnapshot } from "@/server/queries/live-admin";

export const metadata: Metadata = { title: "Employment evidence" };

export default async function EmploymentReviewsPage() {
  const candidates = dataMode() === "supabase" ? (await loadLiveAdminSnapshot()).candidates : db().candidates;
  const pending = candidates.flatMap((candidate) =>
    candidate.experience.filter((entry) => entry.verification?.method === "evidence" && entry.verification.status === "pending" && entry.verification.evidence).map((entry) => ({ candidate, entry })),
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Employment evidence</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Review a file the candidate uploaded because an employer did not respond. Accepting it marks the role documents reviewed. It does not mark the role employer verified, and hiring employers
          cannot open the file.
        </p>
      </div>
      {pending.length === 0 ? (
        <EmptyState title="Nothing waiting" description="Uploaded employment evidence appears here until a platform admin records an outcome." />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {pending.map(({ candidate, entry }) => (
            <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium">{entry.title}</p>
                <p className="text-sm text-muted-foreground">
                  {candidate.fullName} · {entry.employer} · {entry.verification?.evidence?.fileName}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link className="text-sm text-primary hover:underline" href={`/admin/employment-reviews/${candidate.id}/${entry.id}`}>
                  Open file
                </Link>
                <EmploymentReviewActions candidateId={candidate.id} experienceId={entry.id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
