import type { Metadata } from "next";
import Link from "next/link";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { Button } from "@/components/ui/button";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Preview Profile" };

export default async function PreviewProfilePage() {
  const { candidate } = await requireCandidate();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">This is what an employer sees when they open your profile.</p>
        <Button asChild variant="secondary">
          <Link href="/candidate/dashboard">Back to My Dashboard</Link>
        </Button>
      </div>
      <CandidateProfileView
        candidate={candidate}
        email={candidate.email}
        photoUrl={candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
        coverImageUrl={candidate.cover?.kind === "upload" ? `/candidate/profile/cover?v=${encodeURIComponent(candidate.cover.uploadedAt)}` : undefined}
        preview
      />
    </div>
  );
}
