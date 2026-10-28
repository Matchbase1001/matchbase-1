import type { Metadata } from "next";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Profile" };

/** Profile has its own real destination (under Me) — it is not embedded in Today. */
export default async function ProfilePage() {
  const { candidate, user } = await requireCandidate();
  return (
    <>
      <SectionSubnav label="Me" items={ME_VIEWS} className="lg:hidden" />
      <CandidateProfileView
        candidate={candidate}
        email={candidate.email}
        photoUrl={candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
        demo={user.isDemo}
        editable
        messageHref="/candidate/messages"
      />
    </>
  );
}
