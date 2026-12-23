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
        editable
        availabilityHref="/candidate/availability"
        preferencesHref="/candidate/preferences"
      />
      <div className="mt-4 space-y-4">
        {beta ? (
          <button type="button" disabled className="inline-flex cursor-not-allowed items-center gap-2 text-sm font-medium text-muted-foreground/50">
            Resume Builder
            <span className="text-[10px] font-medium">Coming soon</span>
          </button>
        ) : premium ? (
          <a href="/candidate/premium/resume" className="text-sm font-medium text-primary hover:underline">Open Resume Builder</a>
        ) : (
          <PremiumGate title="Resume Builder" body="Premium critiques the resume you upload here against a job. The file upload below stays free." />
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
