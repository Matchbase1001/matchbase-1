import type { Metadata } from "next";
import { AstryxJobList, type AstryxJobRow } from "@/components/astryx/job-list";
import { formatEmploymentTypes } from "@/lib/domain/labels";
import { formatSalaryRange } from "@/lib/matching/units";
import { requireEmployer } from "@/server/auth/session";
import { listOrgJobs, summariseJobs } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "Jobs (Astryx pilot)" };

/** Same data and access rules as /employer/jobs, drawn with Astryx components. */
export default async function AstryxJobsPilotPage() {
  const ctx = await requireEmployer();
  const jobs = (await listOrgJobs(ctx)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rows: AstryxJobRow[] = (await summariseJobs(ctx, jobs)).map((s) => ({
    id: s.job.id,
    title: s.job.title,
    reference: s.job.reference ?? null,
    location: s.job.location.label,
    type: formatEmploymentTypes(s.job.employmentTypes),
    pay: s.job.salary ? formatSalaryRange(s.job.salary) : "Not listed",
    applications: s.applications,
    newLast7d: s.newLast7d,
    status: s.job.status,
  }));
  return <AstryxJobList rows={rows} canCreate={ctx.can("jobs:create")} />;
}
