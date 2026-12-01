import type { Metadata } from "next";
import { VerifyEmploymentForm } from "@/components/candidate/verify-employment-form";
import { EmptyState } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";
import { loadVerificationPortal } from "@/server/actions/employment-verification";

export const metadata: Metadata = { title: "Confirm employment", robots: { index: false }, referrer: "no-referrer" };

export default async function VerifyEmploymentPage({ params }: PageProps<"/verify-employment/[token]">) {
  const { token } = await params;
  const portal = await loadVerificationPortal(token);
  if (portal.state === "expired") {
    return <EmptyState title="This link has expired" description="The candidate can send a new link from their profile. You do not need a Matchbase account." />;
  }
  if (portal.state !== "open" || !portal.title || !portal.startDate) {
    return <EmptyState title="This link is invalid or has expired" description="The candidate can send a new link from their profile. You do not need a Matchbase account." />;
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 py-8">
      <div>
        <p className="text-sm text-muted-foreground">Employment confirmation</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Confirm employment details</h1>
        <p className="mt-2 text-sm font-medium">{portal.title}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {portal.candidateFirstName} · {portal.employer} · {formatDate(portal.startDate, { month: "short", year: "numeric" })} –{" "}
          {portal.endDate ? formatDate(portal.endDate, { month: "short", year: "numeric" }) : "present"}
        </p>
      </div>
      <p className="text-sm">
        Confirm only the facts you know. Correct a field if the candidate&apos;s wording is wrong. This page does not show their contact details, documents, other jobs, or applications. A confirmation is not a reference or a rating of their work.
      </p>
      <VerifyEmploymentForm token={token} title={portal.title} startDate={portal.startDate} endDate={portal.endDate} />
    </div>
  );
}
