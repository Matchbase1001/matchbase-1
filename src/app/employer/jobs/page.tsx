import type { Metadata } from "next";
import Link from "next/link";
import { BriefcaseBusiness, MapPin, Pencil, Plus } from "lucide-react";
import { JobActions, JobStatusBadge } from "@/components/jobs/job-status";
import { ShareJobButton } from "@/components/jobs/share-job";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { MetricTile, MetricTileGrid } from "@/components/shell/app-page";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { formatEmploymentTypes } from "@/lib/domain/labels";
import type { JobStatus } from "@/lib/domain/types";
import { formatSalaryRange } from "@/lib/matching/units";
import { cn, formatDate, formatNumber } from "@/lib/utils";
import { canSeeJob, requireEmployer, visibleJobs } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { summariseJob } from "@/server/queries/employer";
import { loadHiringBoard } from "@/server/queries/live-board";

export const metadata: Metadata = { title: "Jobs" };

const TABS: { value: JobStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "draft", label: "Drafts" },
  { value: "paused", label: "Paused" },
  { value: "closed", label: "Closed" },
];

export default async function JobsPage({ searchParams }: PageProps<"/employer/jobs">) {
  const ctx = await requireEmployer();
  const sp = await searchParams;
  const status = (TABS.find((t) => t.value === sp.status)?.value ?? "all") as JobStatus | "all";
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const board = dataMode() === "supabase" ? await loadHiringBoard(ctx.org.id) : undefined;
  const all = (board ? board.jobs : visibleJobs(ctx)).filter((job) => canSeeJob(ctx, job));
  const openCount = all.filter((j) => j.status === "open").length;
  const draftCount = all.filter((j) => j.status === "draft").length;
  const closedCount = all.filter((j) => j.status === "closed").length;
  const pausedCount = all.filter((j) => j.status === "paused").length;
  const jobs = all
    .filter((j) => status === "all" || j.status === status)
    .filter((j) => !q || `${j.title} ${j.department} ${j.location.label} ${j.reference ?? ""}`.toLowerCase().includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((job) => summariseJob(job, board));

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Jobs that move the needle"
        description={
          canPublishPublicly(ctx.org)
            ? "Open roles, drafts waiting to publish, and live matching outcomes — all in one place."
            : "Business verification is required before a job can be posted as active. You can still create and save drafts."
        }
        actions={
          ctx.can("jobs:create") ? (
            <Button asChild>
              <Link href="/employer/jobs/new">
                <Plus /> New job
              </Link>
            </Button>
          ) : null
        }
      />

      <MetricTileGrid>
        <MetricTile href="/employer/jobs?status=open" label="Open" value={openCount} sub="Live vacancies" alert={openCount === 0} />
        <MetricTile href="/employer/jobs?status=draft" label="Drafts" value={draftCount} sub="Ready to finish" alert={draftCount > 0} />
        <MetricTile href="/employer/jobs?status=paused" label="Paused" value={pausedCount} sub="Temporarily quiet" />
        <MetricTile href="/employer/jobs?status=closed" label="Closed" value={closedCount} sub="Filled or ended" />
      </MetricTileGrid>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Filter by status" className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const count = t.value === "all" ? all.length : all.filter((j) => j.status === t.value).length;
            const active = status === t.value;
            return (
              <Link
                key={t.value}
                href={`/employer/jobs${t.value === "all" ? "" : `?status=${t.value}`}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap",
                  active ? "bg-surface text-foreground shadow-xs ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label} <span className="ml-1 text-xs text-muted-foreground">{count}</span>
              </Link>
            );
          })}
        </nav>
        <form className="w-full sm:w-72" role="search">
          {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
          <label htmlFor="job-search" className="sr-only">
            Search jobs
          </label>
          <input
            id="job-search"
            name="q"
            defaultValue={q}
            type="search"
            placeholder="Search jobs…"
            className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary/30"
          />
        </form>
      </div>

      {jobs.length === 0 ? (
        <EmptyState
          icon={<BriefcaseBusiness />}
          title={q ? "No jobs match your search" : status === "draft" ? "No drafts" : "No jobs here yet"}
          description={
            status === "draft"
              ? "When you create a job and choose Save as draft, it's kept here so you can finish it later."
              : "Create a vacancy, define essential and preferred requirements, and share the application link."
          }
          action={
            ctx.can("jobs:create") ? (
              <Button asChild>
                <Link href="/employer/jobs/new">Create a job</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Job
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Applications
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Meet essentials
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Missing info
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Pay
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Created
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {jobs.map(({ job, applications, counts, newLast7d }) => (
                  <tr key={job.id} className="border-b border-border last:border-0 hover:bg-surface-subtle">
                    <td className="px-4 py-3">
                      <Link href={job.status === "draft" && ctx.can("jobs:edit") ? `/employer/jobs/new?draft=${job.id}` : `/employer/jobs/${job.id}`} className="font-medium hover:text-primary hover:underline">
                        {job.title}
                      </Link>
                      {job.status === "draft" && ctx.can("jobs:edit") ? (
                        <Link href={`/employer/jobs/new?draft=${job.id}`} className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                          <Pencil className="size-3" aria-hidden /> Continue editing
                        </Link>
                      ) : null}
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3" aria-hidden /> {job.location.label}
                        </span>
                        <span>{formatEmploymentTypes(job.employmentTypes)}</span>
                        {job.reference ? <span>Ref {job.reference}</span> : null}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <JobStatusBadge status={job.status} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <Link href={`/employer/jobs/${job.id}/applications`} className="hover:text-primary hover:underline">
                        {formatNumber(applications)}
                      </Link>
                      {newLast7d ? <span className="ml-1 text-xs text-primary">+{newLast7d}</span> : null}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatNumber(counts.meets)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatNumber(counts.insufficient_info)}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">
                      {job.salary ? (
                        formatSalaryRange(job.salary)
                      ) : (
                        <span aria-label="Pay not listed" title="Pay not listed">
                          —
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{formatDate(job.createdAt)}</td>
                    <td className="px-3 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {job.status !== "draft" && job.slug ? <ShareJobButton jobId={job.id} slug={job.slug} /> : null}
                        <JobActions jobId={job.id} jobTitle={job.title} status={job.status} canEdit={ctx.can("jobs:edit")} canPublish={ctx.can("jobs:publish")} publishBlocked={!canPublishPublicly(ctx.org)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
