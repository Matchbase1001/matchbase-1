import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { AvailabilityPanel } from "@/components/candidate/availability-panel";
import { FreshnessBadge } from "@/components/matching/status";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { freshness } from "@/lib/domain/freshness";
import { requireCandidate } from "@/server/auth/session";
import { candidateApplications } from "@/server/queries/candidate";

export const metadata: Metadata = { title: "Availability" };

/** Availability editing lives here (under Me), not embedded in Today. */
export default async function AvailabilityPage() {
  const { candidate } = await requireCandidate();
  const avFresh = freshness(candidate.availabilityUpdatedAt, "availability");
  const shareApps = candidateApplications(candidate)
    .filter((a) => a.stage !== "closed" && a.stage !== "hired")
    .map((a) => ({ id: a.id, label: `${a.jobTitle} · ${a.orgName}` }));
  return (
    <>
      <PageHeader
        eyebrow="Me"
        title="When you can work"
        description="Your general hours for job search and matching. Workplace rosters use a separate schedule."
      />
      <SectionSubnav label="Me" items={ME_VIEWS} className="lg:hidden" />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FreshnessBadge status={avFresh.status} label={avFresh.label} />
      </div>
      <AvailabilityPanel key={candidate.availabilityUpdatedAt} initial={candidate.availability} applications={shareApps} />
    </>
  );
}
