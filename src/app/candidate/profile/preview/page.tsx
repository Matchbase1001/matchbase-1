import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CandidateProfileView } from "@/components/candidate/profile-view";
import { PreviewCard } from "@/components/talent/preview-card";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { requireCandidate } from "@/server/auth/session";
import { toPreview } from "@/server/queries/marketplace";

export const metadata: Metadata = { title: "Preview profile" };

/**
 * Preview profile: the candidate sees their profile exactly as employers do.
 * Two real employer surfaces, rendered with the same components employers
 * get — nothing is mocked up for this page:
 *  1. the anonymised marketplace preview (talent pool), and
 *  2. the full applicant profile an employer sees after an application.
 */
export default async function PreviewProfilePage() {
  const { candidate } = await requireCandidate();
  const discoverable = candidate.marketplace.discoverable;

  return (
    <>
      <PageHeader title="Preview profile" description="This is how employers see you. Nothing here is editable — change anything from Profile, then come back and check it." />
      <SectionSubnav label="Me" items={ME_VIEWS} className="lg:hidden" />

      <div className="space-y-8">
        <section aria-labelledby="pv-marketplace">
          <h2 id="pv-marketplace" className="text-base font-semibold">Marketplace preview</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            What employers browsing the talent pool see <em>before</em> you apply: anonymised — no name, photo or contact details.
          </p>
          {discoverable ? (
            <PreviewCard p={toPreview(candidate)} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Your profile isn&apos;t discoverable</CardTitle>
                <CardDescription>
                  Employers can&apos;t find you on the marketplace, so there is no marketplace preview to show.{" "}
                  <Link href="/candidate/privacy" className="font-medium text-primary hover:underline">Change visibility in Privacy</Link>
                </CardDescription>
              </CardHeader>
            </Card>
          )}
        </section>

        <section aria-labelledby="pv-applicant">
          <h2 id="pv-applicant" className="text-base font-semibold">Applicant view</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            What an employer sees <em>after</em> you apply for their job, including the details you share with that application.
          </p>
          <CandidateProfileView
            candidate={candidate}
            email={candidate.email}
            photoUrl={candidate.photo ? `/candidate/profile/photo?v=${encodeURIComponent(candidate.photo.uploadedAt)}` : undefined}
            preview
          />
        </section>

        <Card>
          <CardContent className="py-4">
            <p className="text-sm">
              Something look wrong? <Link href="/candidate/profile" className="font-medium text-primary hover:underline">Edit your profile</Link> ·{" "}
              <Link href="/candidate/availability" className="font-medium text-primary hover:underline">Update availability</Link> ·{" "}
              <Link href="/candidate/privacy" className="font-medium text-primary hover:underline">Review privacy settings</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
