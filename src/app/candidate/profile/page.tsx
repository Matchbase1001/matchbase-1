import type { Metadata } from "next";
import { PremiumGate } from "@/components/premium/premium-gate";
import { ResumeUpload } from "@/components/candidate/resume-upload";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { MeSectionSubnav } from "@/components/shell/me-section-subnav";
import { isBetaMode } from "@/server/beta/mode";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";

export const metadata: Metadata = { title: "Profile" };

/** Profile has its own real destination (under Me) — it is not embedded in Today. */
export default async function ProfilePage() {
  const { user, candidate } = await requireCandidate();
  const premium = await hasPremium(user.id);
  return (
    <>
      <MeSectionSubnav className="lg:hidden" />
      <CandidateProfileView
        candidate={candidate}
        email={candidate.email}
        photoUrl={candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
        coverImageUrl={candidate.cover?.kind === "upload" ? `/candidate/profile/cover?v=${encodeURIComponent(candidate.cover.uploadedAt)}` : undefined}
        hideVerify={await isBetaMode()}
        editable
        availabilityHref="/candidate/availability"
        preferencesHref="/candidate/preferences"
      />
      <div className="mt-4 space-y-4">
        {premium ? (
          <a href="/candidate/premium/resume" className="text-sm font-medium text-primary hover:underline">Open resume builder</a>
        ) : (
          <PremiumGate title="AI Resume Builder" body="Build extra resume versions from this profile. The file upload below stays free." />
        )}
        <ResumeUpload
          current={
            candidate.resume
              ? { fileName: candidate.resume.fileName, sizeBytes: candidate.resume.sizeBytes, uploadedAt: candidate.resume.uploadedAt }
              : null
          }
        />
      </div>
    </>
  );
}
