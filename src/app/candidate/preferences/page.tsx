import type { Metadata } from "next";
import { PreferencesEditor } from "@/components/candidate/preferences-editor";
import { PageHeader } from "@/components/ui/misc";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { LOCATION_PRESETS } from "@/lib/jobs/details";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Preferences" };

export default async function PreferencesPage() {
  const { candidate: c } = await requireCandidate();
  const p = c.preferences;
  const currency = LOCATION_PRESETS.find((x) => x.city === c.location.city)?.currency ?? "AUD";
  return (
    <>
      <SectionSubnav label="Me" items={ME_VIEWS} className="lg:hidden" />
      <PageHeader
        eyebrow="Me"
        title="What works for you"
        description="Jobs match both ways — their requirements and your preferences."
      />
      <PreferencesEditor
        key={c.profileUpdatedAt}
        defaultCurrency={currency}
        initial={{
          desiredTitles: p.desiredTitles,
          industries: p.industries,
          employmentTypes: p.employmentTypes,
          arrangements: p.arrangements,
          salary: p.salary,
          weeklyHours: p.weeklyHours,
          preferredLocations: p.preferredLocations,
          maxCommuteKm: p.maxCommuteKm,
          startDate: p.startDate?.slice(0, 10) ?? "",
          willingToRelocate: p.willingToRelocate,
        }}
      />
    </>
  );
}
