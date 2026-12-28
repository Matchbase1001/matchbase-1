import type { Metadata } from "next";
import Link from "next/link";
import { DeleteAccountCard } from "@/components/account/delete-account-card";
import { NotificationSettings } from "@/components/candidate/notification-settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { MeSectionSubnav } from "@/components/shell/me-section-subnav";
import { formatDate } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default async function CandidateSettingsPage() {
  const { candidate, user } = await requireCandidate();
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
              <Link href="/candidate/premium/billing" className="font-medium text-primary hover:underline">Premium billing</Link>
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
        <DeleteAccountCard />
      </div>
    </>
  );
}
