import "server-only";
import type { Application, Job, MatchResult } from "@/lib/domain/types";
import { mapJobRow } from "@/lib/hiring/hiring-map";
import { assertJobAccess, canSeeJob, type EmployerContext } from "@/server/auth/session";
import { dataMode, getHiringRepo, StorageError } from "@/server/db";
import { db } from "@/server/demo/store";
import { userClient } from "@/server/supabase/clients";
import { getJobMatches, matchApplication } from "@/server/services/matching";

/**
 * Hiring reads that work in both data modes.
 *
 * Demo mode keeps using the local store (and its match cache). Supabase mode
 * reads through the hiring repository with the signed-in user's row level
 * security, so pages and actions built on these helpers never touch the demo
 * store on the live site.
 */

export async function listOrgJobs(ctx: EmployerContext): Promise<Job[]> {
  if (dataMode() === "demo") return db().jobs.filter((j) => canSeeJob(ctx, j));
  const jobs = await getHiringRepo().listJobs(ctx.org.id);
  return jobs.filter((j) => canSeeJob(ctx, j));
}

/** The job if this member can see it; 404 otherwise (never leaks existence). */
export async function getOrgJob(ctx: EmployerContext, jobId: string): Promise<Job> {
  if (dataMode() === "demo")
    return assertJobAccess(
      ctx,
      db().jobs.find((j) => j.id === jobId),
    );
  const job = await getHiringRepo().getJob(ctx.org.id, jobId);
  return assertJobAccess(ctx, job ?? undefined);
}

export async function listJobApplications(ctx: EmployerContext, jobId: string): Promise<Application[]> {
  if (dataMode() === "demo") return db().applications.filter((a) => a.jobId === jobId);
  return getHiringRepo().listApplications(ctx.org.id, { jobId });
}

export async function listOrgApplications(ctx: EmployerContext): Promise<Application[]> {
  if (dataMode() === "demo") return db().applications.filter((a) => a.orgId === ctx.org.id);
  return getHiringRepo().listApplications(ctx.org.id);
}

/** Match results keyed by application id. Demo mode uses the cached matcher; live mode evaluates in memory. */
export function matchesFor(job: Job, applications: Application[]): Map<string, MatchResult> {
  if (dataMode() === "demo") return getJobMatches(job);
  return new Map(applications.map((a) => [a.id, matchApplication(job, a)]));
}

export interface PublicJob {
  job: Job;
  orgName: string;
}

function publicRow(row: Record<string, unknown>): PublicJob {
  return { job: mapJobRow({ ...row, status: row.status ?? "open" }), orgName: String(row.org_name ?? "Employer") };
}

/**
 * A published job by its public slug. Live mode reads the `public_job_postings`
 * view, which only exposes open jobs of active organisations and works for
 * signed-out visitors.
 */
export async function getPublicJobBySlug(slug: string): Promise<PublicJob | null> {
  if (dataMode() === "demo") {
    const state = db();
    const job = state.jobs.find((j) => j.slug === slug && j.status !== "draft");
    if (!job) return null;
    return { job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer" };
  }
  const sb = await userClient();
  const { data, error } = await sb.from("public_job_postings").select("*").eq("slug", slug).maybeSingle();
  if (error) throw new StorageError(`Could not load job advert: ${error.message}`, "unavailable");
  return data ? publicRow(data as Record<string, unknown>) : null;
}

export async function getPublicJobById(jobId: string): Promise<PublicJob | null> {
  if (dataMode() === "demo") {
    const state = db();
    const job = state.jobs.find((j) => j.id === jobId && j.status === "open");
    if (!job) return null;
    return { job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer" };
  }
  const sb = await userClient();
  const { data, error } = await sb.from("public_job_postings").select("*").eq("id", jobId).maybeSingle();
  if (error) throw new StorageError(`Could not load job advert: ${error.message}`, "unavailable");
  return data ? publicRow(data as Record<string, unknown>) : null;
}

/** Open jobs shown in job search (marketplace-visible, organisation not suspended). */
export async function listPublicJobs(limit = 500): Promise<PublicJob[]> {
  if (dataMode() === "demo") {
    const state = db();
    return state.jobs.filter((j) => j.status === "open" && j.marketplaceVisible).map((job) => ({ job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer" }));
  }
  const sb = await userClient();
  const { data, error } = await sb.from("public_job_postings").select("*").eq("marketplace_visible", true).order("published_at", { ascending: false }).limit(limit);
  if (error) throw new StorageError(`Could not load jobs: ${error.message}`, "unavailable");
  return (data ?? []).map((r) => publicRow(r as Record<string, unknown>));
}
