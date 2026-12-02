import { Suspense } from "react";
import Link from "next/link";
import { MapPin, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { JobPreviewButton } from "@/components/jobs/job-preview";
import { JobActions, JobStatusBadge } from "@/components/jobs/job-status";
import { JobTabs } from "@/components/jobs/job-tabs";
import { PageHeader } from "@/components/ui/misc";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { ARRANGEMENT_LABELS, formatEmploymentTypes } from "@/lib/domain/labels";
import { formatSalaryRange } from "@/lib/matching/units";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";

export default async function JobLayout({ children, params }: LayoutProps<"/employer/jobs/[id]">) {
  const { id } = await params;
  const ctx = await requireEmployer();
  const job = assertJobAccess(
    ctx,
    db().jobs.find((j) => j.id === id),
  );
  const count = db().applications.filter((a) => a.jobId === job.id).length;
  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        breadcrumbs={[{ label: "Jobs", href: "/employer/jobs" }, { label: job.title }]}
        title={job.title}
        badge={<JobStatusBadge status={job.status} />}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden /> {job.location.label}
            </span>
            <span>{formatEmploymentTypes(job.employmentTypes)}</span>
            <span>{ARRANGEMENT_LABELS[job.arrangement]}</span>
            {job.salary ? <span>{formatSalaryRange(job.salary)}</span> : null}
            <span>
              {job.positions} position{job.positions === 1 ? "" : "s"}
            </span>
          </span>
        }
        actions={
          <>
            <JobPreviewButton job={job} orgName={ctx.org.name} />
            <JobActions jobId={job.id} jobTitle={job.title} status={job.status} canEdit={ctx.can("jobs:edit")} canPublish={ctx.can("jobs:publish")} publishBlocked={!canPublishPublicly(ctx.org)} />
          </>
        }
      />
      {job.status === "draft" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-sm" data-testid="draft-banner">
          <p>
            <span className="font-medium">This job is a draft.</span>{" "}
            <span className="text-muted-foreground">
              Only your team can see it.
              {canPublishPublicly(ctx.org)
                ? " Finish it and post it as an active job when it's ready."
                : " Business verification is required before it can be posted as an active job."}
            </span>
          </p>
          {ctx.can("jobs:edit") ? (
            <Button asChild size="sm">
              <Link href={`/employer/jobs/new?draft=${job.id}`}>
                <Pencil /> Continue editing
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="mb-6">
        <Suspense>
          <JobTabs jobId={job.id} applicationCount={count} />
        </Suspense>
      </div>
      {children}
    </>
  );
}
