import type { Metadata } from "next";
import { ProfileEditor } from "@/components/candidate/profile-editor";
import { FreshnessBadge } from "@/components/matching/status";
import { PageHeader } from "@/components/ui/misc";
import { freshness } from "@/lib/domain/freshness";
import { LOCATION_PRESETS } from "@/lib/jobs/details";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const { candidate: c } = await requireCandidate();
  const preset = Math.max(
    0,
    LOCATION_PRESETS.findIndex((p) => p.city === c.location.city),
  );
  const f = freshness(c.profileUpdatedAt, "profile");
  return (
    <>
      <PageHeader title="Your profile" description="Reused whenever you apply, so you only type it once." badge={<FreshnessBadge status={f.status} label={f.label} />} />
      <ProfileEditor
        key={c.profileUpdatedAt}
        initial={{
          fullName: c.fullName,
          preferredName: c.preferredName,
          phone: c.phone ?? "",
          headline: c.headline,
          summary: c.summary,
          locationLabel: c.location.label === "Not provided" ? "" : c.location.label,
          locationPreset: preset,
          searchStatus: c.searchStatus,
          skills: c.skills,
          yearsExperience: c.yearsExperience,
          workRights: c.workRights ?? null,
          qualifications: c.qualifications.map((q) => ({ name: q.name, issuer: q.issuer ?? "", expiresAt: q.expiresAt?.slice(0, 10) ?? "", source: q.source })),
          experience: c.experience.map((e) => ({
            id: e.id,
            title: e.title,
            employer: e.employer,
            industry: e.industry,
            startDate: e.startDate.slice(0, 10),
            endDate: e.endDate?.slice(0, 10) ?? "",
            responsibilities: e.responsibilities,
            source: e.source,
          })),
        }}
      />
    </>
  );
}
