import type { Metadata } from "next";
import Link from "next/link";
import { Eye } from "lucide-react";
import { ProfileEditor } from "@/components/candidate/profile-editor";
import { FreshnessBadge } from "@/components/matching/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { freshness } from "@/lib/domain/freshness";
import { summariseAvailability } from "@/lib/domain/time";
import { AUSTRALIAN_REGIONS, postcodeFromLabel } from "@/lib/jobs/details";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "My Details" };

export default async function MyDetailsPage() {
  const { candidate: c } = await requireCandidate();
  const preset = Math.max(
    0,
    AUSTRALIAN_REGIONS.findIndex((p) => p.city === c.location.city),
  );
  const f = freshness(c.profileUpdatedAt, "profile");
  const av = freshness(c.availabilityUpdatedAt, "availability");
  const pay = freshness(c.salaryUpdatedAt, "salary");
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Settings", href: "/candidate/settings" }, { label: "My Details" }]}
        title="My Details"
        description="This is what an employer sees when they open your application. You only type it once."
        badge={<FreshnessBadge status={f.status} label={f.label} />}
        actions={
          <Button asChild>
            <Link href="/candidate/dashboard/preview">
              <Eye /> Preview Profile
            </Link>
          </Button>
        }
      />
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Keep your profile current</CardTitle>
          <CardDescription>Employers see when information was last updated.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Freshness label="Availability" detail={summariseAvailability(c.availability)} status={av.status} when={av.label} href="/candidate/availability" />
          <Freshness
            label="Pay expectation"
            detail={c.preferences.salary ? `${c.preferences.salary.currency} ${c.preferences.salary.amount} per ${c.preferences.salary.period}` : "Not set"}
            status={pay.status}
            when={pay.label}
            href="/candidate/preferences"
          />
        </CardContent>
      </Card>
      <ProfileEditor
        key={c.profileUpdatedAt}
        photoUploadedAt={c.photo?.uploadedAt}
        resume={c.resume ? { fileName: c.resume.fileName, sizeBytes: c.resume.sizeBytes, uploadedAt: c.resume.uploadedAt } : null}
        initial={{
          fullName: c.fullName,
          preferredName: c.preferredName,
          phone: c.phone ?? "",
          headline: c.headline,
          summary: c.summary,
          postcode: postcodeFromLabel(c.location.label),
          locationPreset: preset,
          searchStatus: c.searchStatus,
          skills: c.skills,
          workRightsText: c.workRightsText ?? "",
          qualifications: c.qualifications.map((q) => ({ name: q.name, issuer: q.issuer ?? "", expiresAt: q.expiresAt?.slice(0, 10) ?? "", source: q.source })),
          experience: c.experience.map((e) => ({
            id: e.id,
            title: e.title,
            employer: e.employer,
            industry: e.industry,
            startDate: e.startDate.slice(0, 10),
            endDate: e.endDate?.slice(0, 10) ?? "",
            responsibilities: e.responsibilities,
            source: e.source,
          })),
        }}
      />
    </>
  );
}

function Freshness({ label, detail, status, when, href }: { label: string; detail: string; status: "fresh" | "ageing" | "stale"; when: string; href: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg bg-surface-subtle p-3">
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        <p className="truncate text-[13px] text-muted-foreground">{detail}</p>
        <p className={status === "stale" ? "text-xs text-warning-fg" : "text-xs text-muted-foreground"}>{when}</p>
      </div>
      <Button asChild variant="secondary" size="sm">
        <Link href={href}>{status === "fresh" ? "Edit" : "Confirm"}</Link>
      </Button>
    </div>
  );
}
