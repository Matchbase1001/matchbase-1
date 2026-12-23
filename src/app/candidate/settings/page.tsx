import type { Metadata } from "next";
import Link from "next/link";
import { NotificationSettings } from "@/components/candidate/notification-settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { MeSectionSubnav } from "@/components/shell/me-section-subnav";
import { formatDate } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";

export const metadata: Metadata = { title: "Settings" };

export default async function CandidateSettingsPage() {
  const { candidate, user } = await requireCandidate();
  const beta = await isBetaMode();
  return (
    <>
      <MeSectionSubnav className="lg:hidden" />
      <PageHeader
        eyebrow="Me"
        title="Account settings"
        description="Notifications and the details that identify you on Matchbase."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>Notifications</CardTitle>
          </CardHeader>
          <CardContent>
            <NotificationSettings key={JSON.stringify(candidate.notificationPrefs)} initial={candidate.notificationPrefs} />
          </CardContent>
        </Card>
        <Card className="self-start">
          <CardHeader>
            <CardTitle>Account</CardTitle>
            <CardDescription>Member since {formatDate(user.createdAt)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Email: </span>
              {user.email}
            </p>
            <p>
              {beta ? (
                <button type="button" disabled className="cursor-not-allowed font-medium text-muted-foreground/50">
                  Premium billing · Coming soon
                </button>
              ) : (
                <Link href="/candidate/premium/billing" className="font-medium text-primary hover:underline">Premium billing</Link>
              )}
            </p>
            <p className="text-[13px] text-muted-foreground">
              Profile details, qualifications, and availability live on{" "}
              <Link href="/candidate/profile" className="text-primary hover:underline">
                Profile
              </Link>
              . Manage visibility and data on the{" "}
              <Link href="/candidate/privacy" className="text-primary hover:underline">
                privacy page
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
