import type { Metadata } from "next";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { NotificationSettings } from "@/components/candidate/notification-settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default async function CandidateSettingsPage() {
  const { candidate, user } = await requireCandidate();
  return (
    <>
      <PageHeader title="Settings" />
      <div className="mb-6">
        <Button asChild>
          <Link href="/candidate/settings/details">
            <UserRound /> My Details
          </Link>
        </Button>
      </div>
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
            <p className="text-[13px] text-muted-foreground">
              Applying and keeping a profile are always free. Manage visibility and data on the{" "}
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
