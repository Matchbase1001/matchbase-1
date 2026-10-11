import type { Metadata } from "next";
import { AvailabilityPanel } from "@/components/candidate/availability-panel";
import { FreshnessBadge } from "@/components/matching/status";
import { PageHeader } from "@/components/ui/misc";
import { freshness } from "@/lib/domain/freshness";
import { requireCandidate } from "@/server/auth/session";
import { candidateApplications } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "Availability" };

export default async function AvailabilityPage() {
  const { candidate } = await requireCandidate();
  const f = freshness(candidate.availabilityUpdatedAt, "availability");
  const apps = candidateApplications(candidate)
    .filter((a) => a.stage !== "closed" && a.stage !== "hired")
    .map((a) => ({ id: a.id, label: `${a.jobTitle} · ${a.orgName}` }));
  return (
    <>
      <PageHeader title="Availability" description="Keeping this current means fewer questions from employers." badge={<FreshnessBadge status={f.status} label={f.label} />} />
      <AvailabilityPanel key={candidate.availabilityUpdatedAt} initial={candidate.availability} applications={apps} />
    </>
  );
}
