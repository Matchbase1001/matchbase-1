import type { Metadata } from "next";
import { ResumeUpload } from "@/components/candidate/resume-upload";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { MeSectionSubnav } from "@/components/shell/me-section-subnav";
import { isBetaMode } from "@/server/beta/mode";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Profile" };

/** Profile has its own real destination (under Me) — it is not embedded in Today. */
export default async function ProfilePage() {
  const { candidate } = await requireCandidate();
  const beta = await isBetaMode();
  return (
    <>
      <MeSectionSubnav className="lg:hidden" />
      <CandidateProfileView
        candidate={candidate}
        email={candidate.email}
        photoUrl={candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
        coverImageUrl={candidate.cover?.kind === "upload" ? `/candidate/profile/cover?v=${encodeURIComponent(candidate.cover.uploadedAt)}` : undefined}
        hideVerify={beta}
        hidePreferences={beta}
        editable
        availabilityHref="/candidate/availability"
        preferencesHref="/candidate/preferences"
      />
      <div className="mt-4">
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
