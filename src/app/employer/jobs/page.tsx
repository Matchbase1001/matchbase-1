import type { Metadata } from "next";
import { AstryxJobList, type AstryxJobRow } from "@/components/astryx/job-list";
import { parseStatusFilter } from "@/components/astryx/job-status-filter";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { formatEmploymentTypes } from "@/lib/domain/labels";
import { publicApplicationUrl } from "@/lib/jobs/public-link";
import { formatSalaryRange } from "@/lib/matching/units";
import { formatDate } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { listOrgJobs, summariseJobs } from "@/server/queries/hiring-data";
import { perfLog, perfStart } from "@/server/perf-log";

export const metadata: Metadata = { title: "Jobs" };

/** The organisation's jobs, drawn with Astryx components. */
export default async function JobsPage({ searchParams }: { searchParams: Promise<{ status?: string | string[] }> }) {
  const started = perfStart();
  try {
  const { status } = await searchParams;
  const ctx = await requireEmployer();
  const jobs = (await listOrgJobs(ctx)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rows: AstryxJobRow[] = (await summariseJobs(ctx, jobs)).map((s) => ({
    id: s.job.id,
    slug: s.job.slug,
    title: s.job.title,
    reference: s.job.reference ?? null,
    location: s.job.location.label,
    type: formatEmploymentTypes(s.job.employmentTypes),
    pay: s.job.salary ? formatSalaryRange(s.job.salary) : "Not listed",
    applications: s.applications,
    newLast7d: s.newLast7d,
    meets: s.counts.meets,
    missing: s.counts.insufficient_info,
    createdAt: s.job.createdAt,
    createdLabel: formatDate(s.job.createdAt),
    status: s.job.status,
    applyUrl: s.job.status !== "draft" && s.job.slug ? publicApplicationUrl(s.job.slug) : null,
  }));
  return (
    <AstryxJobList
      rows={rows}
      initialStatus={parseStatusFilter(status)}
      permissions={{ canCreate: ctx.can("jobs:create"), canEdit: ctx.can("jobs:edit"), canPublish: ctx.can("jobs:publish"), publishBlocked: !canPublishPublicly(ctx.org) }}
    />
  );
  } finally {
    perfLog("page.employer.jobs", started);
  }
}
