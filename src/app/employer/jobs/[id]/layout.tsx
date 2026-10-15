import { Suspense } from "react";
import { MapPin } from "lucide-react";
import { JobPreviewButton } from "@/components/jobs/job-preview";
import { JobActions, JobStatusBadge } from "@/components/jobs/job-status";
import { JobTabs } from "@/components/jobs/job-tabs";
import { PageHeader } from "@/components/ui/misc";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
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
        breadcrumbs={[{ label: "Jobs", href: "/employer/jobs" }, { label: job.title }]}
        title={job.title}
        badge={<JobStatusBadge status={job.status} />}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden /> {job.location.label}
            </span>
            <span>{EMPLOYMENT_TYPE_LABELS[job.employmentType]}</span>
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
            <JobActions jobId={job.id} status={job.status} canEdit={ctx.can("jobs:edit")} canPublish={ctx.can("jobs:publish")} publishBlocked={!canPublishPublicly(ctx.org)} />
          </>
        }
      />
      <div className="mb-6">
        <Suspense>
          <JobTabs jobId={job.id} applicationCount={count} />
        </Suspense>
      </div>
      {children}
    </>
  );
}
