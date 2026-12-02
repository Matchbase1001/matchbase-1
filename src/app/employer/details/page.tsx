import type { Metadata } from "next";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { WorkplaceLocationsCard } from "@/components/settings/workplace-locations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NoAccess, PageHeader } from "@/components/ui/misc";
import { formatAbn } from "@/lib/abn/format";
import { FULLY_VERIFY_HREF, VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Details" };

export default async function EmployerDetailsPage() {
  const ctx = await requireEmployer();
  if (!ctx.can("settings:manage")) return <NoAccess description="Only people whose permission set includes organisation settings can view business details." />;
  const verification = ctx.org.verification;
  const status = VERIFICATION_LABELS[verificationStatus(ctx.org)];

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Details"
        description="The company on this account, and the stores or branches people can be assigned to."
      />
      <div className="max-w-4xl space-y-6">
        <Card id="business">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="size-4 text-primary" aria-hidden /> Business details
              </CardTitle>
              <CardDescription className="mt-1">{status.description}</CardDescription>
            </div>
            <Badge tone={status.tone} data-testid="business-status">
              {status.label}
            </Badge>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">Company name</dt>
              <dd className="font-medium">{verification?.abr?.legalName ?? ctx.org.legalName ?? ctx.org.name}</dd>
              <dt className="text-muted-foreground">ABN</dt>
              <dd className="font-mono">{ctx.org.abn || verification?.checkedAbn ? formatAbn(ctx.org.abn ?? verification?.checkedAbn ?? "") : "Not recorded"}</dd>
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {verificationStatus(ctx.org) !== "business_verified" ? (
                <Button asChild size="sm">
                  <Link href={FULLY_VERIFY_HREF}>Verify your business</Link>
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">To change your ABN or legal name, contact Matchbase Support from an authorised representative.</p>
            </div>
          </CardContent>
        </Card>

        <WorkplaceLocationsCard workplaces={ctx.org.workplaces ?? []} />
      </div>
    </>
  );
}
