import type { Metadata } from "next";
import { VerifyEmploymentForm } from "@/components/candidate/verify-employment-form";
import { EmptyState } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";
import { EMPLOYMENT_VERIFY_PURPOSE, verifyToken } from "@/server/auth/tokens";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Confirm employment", robots: { index: false }, referrer: "no-referrer" };

export default async function VerifyEmploymentPage({ params }: PageProps<"/verify-employment/[token]">) {
  const { token } = await params;
  const subject = verifyToken(EMPLOYMENT_VERIFY_PURPOSE, token);
  const [candidateId, experienceId, requestId] = subject?.split(":") ?? [];
  const candidate = candidateId ? db().candidates.find((item) => item.id === candidateId) : undefined;
  const entry = candidate?.experience.find((item) => item.id === experienceId);
  const open = entry && entry.verification?.requestId === requestId && entry.verification.status !== "verified" && entry.verification.status !== "unable_to_verify";
  if (!candidate || !entry || !open) {
    return <EmptyState title="This link is invalid or has expired" description="The candidate can send a new link from their profile. You do not need a Matchbase account." />;
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 py-8">
      <div>
        <p className="text-sm text-muted-foreground">Employment confirmation</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{entry.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {entry.employer} · {formatDate(entry.startDate, { month: "short", year: "numeric" })} – {entry.endDate ? formatDate(entry.endDate, { month: "short", year: "numeric" }) : "present"}
        </p>
      </div>
      <p className="text-sm">Confirm only if this person worked in this role for these dates. This page does not show their contact details, documents, or the rest of their profile.</p>
      <VerifyEmploymentForm token={token} />
    </div>
  );
}
