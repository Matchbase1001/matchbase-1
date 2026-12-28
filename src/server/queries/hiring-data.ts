import "server-only";
import { notFound } from "next/navigation";
import type { Application, AuditLog, Candidate, CandidateInvitation, DataAccessLog, Invoice, ClarificationRequest, ImportJob, Interview, Job, MatchingRun, MatchResult } from "@/lib/domain/types";
import { mapApplicationRow, mapCandidateRow, mapClarificationRow, mapInterviewRow, mapInvitationRow, mapJobRow } from "@/lib/hiring/hiring-map";
import { assertJobAccess, canSeeJob, type EmployerContext } from "@/server/auth/session";
import { dataMode, getHiringRepo, StorageError } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { mapLimit } from "@/server/db/paging";
import { candidateApplications, type CandidateApplicationRow } from "@/server/queries/candidate";
import { loadOrganisationBrief } from "@/server/queries/workplace";
import { attachCandidatePhoto, attachCandidatePhotos } from "@/server/queries/candidate-photo";
import { getJobMatches, getMatch, matchApplication, outcomeCounts } from "@/server/services/matching";
import { summariseJob, userName as demoUserName, type DashboardSource, type JobSummary } from "@/server/queries/employer";
import type { ApplicationsSource } from "@/server/queries/applications";

/**
 * Hiring reads that work in both data modes.
 *
 * Demo mode keeps using the local store (and its match cache). Supabase mode
 * reads through the hiring repository with the signed-in user's row level
 * security, so pages and actions built on these helpers never touch the demo
 * store on the live site.
 */

async function loadCandidatesByIds(ids: string[]): Promise<Candidate[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const repo = getHiringRepo();
  if (dataMode() === "demo") {
    return attachCandidatePhotos((await Promise.all(unique.map((id) => repo.getCandidate(id)))).filter((c): c is Candidate => !!c));
  }
  const sb = await userClient();
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 80) chunks.push(unique.slice(i, i + 80));
  // A few chunks at a time: 10,000 applicants is 125 chunks.
  const pages = await mapLimit(chunks, 6, async (chunk) => {
    const { data, error } = await sb.from("candidates").select("*").in("id", chunk);
    if (error) throw new StorageError(`Could not load candidates: ${error.message}`, "unavailable", { cause: error });
    return (data ?? []).map((row) => mapCandidateRow(row as Record<string, unknown>));
  });
  return attachCandidatePhotos(pages.flat());
}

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

async function listLiveImportJobs(orgId: string, jobId?: string): Promise<ImportJob[]> {
  const sb = await userClient();
  let query = sb.from("import_jobs").select("*").eq("org_id", orgId).order("created_at", { ascending: false });
  if (jobId) query = query.eq("job_id", jobId);
  const { data } = await query;
  return (data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      orgId: String(r.org_id),
      jobId: String(r.job_id),
      fileName: String(r.file_name ?? ""),
      status: (r.status as ImportJob["status"]) ?? "completed",
      totalRows: Number(r.total_rows ?? 0),
      importedRows: Number(r.imported_rows ?? 0),
      duplicateRows: Number(r.duplicate_rows ?? 0),
      errorRows: Number(r.error_rows ?? 0),
      errors: Array.isArray(r.errors) ? (r.errors as ImportJob["errors"]) : [],
      createdBy: String(r.created_by ?? ""),
      createdAt: String(r.created_at ?? new Date(0).toISOString()),
    };
  });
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

/**
 * A job a signed-in candidate may open from Find work.
 * Live candidates cannot read the jobs table, so open adverts come from the public view.
 * Jobs they already applied to or were invited to can still be opened after they leave search.
 */
export async function loadCandidateJob(candidateId: string, jobId: string): Promise<PublicJob | null> {
  if (dataMode() === "demo") {
    const state = db();
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job || job.status === "draft") return null;
    const applied = state.applications.some((a) => a.jobId === job.id && a.candidateId === candidateId);
    const invited = state.candidateInvitations.some((i) => i.jobId === job.id && i.candidateId === candidateId);
    if (!(job.marketplaceVisible && job.status === "open") && !invited && !applied) return null;
    return { job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer" };
  }

  const repo = getHiringRepo();
  const sbUser = await userClient();
  const [memberJob, publicJob, ownApp, invitations] = await Promise.all([
    repo.getJobById(jobId),
    getPublicJobById(jobId),
    sbUser.from("applications").select("id").eq("candidate_id", candidateId).eq("job_id", jobId).maybeSingle(),
    repo.listInvitations({ candidateId }),
  ]);
  if (ownApp.error) throw new StorageError(`Could not load your application: ${ownApp.error.message}`, "unavailable");
  const applied = Boolean(ownApp.data);
  const invited = invitations.some((i) => i.jobId === jobId);
  let job = memberJob ?? publicJob?.job ?? null;
  if (!job && (applied || invited)) {
    const sb = serviceClient();
    const { data, error } = await sb.from("jobs").select("*").eq("id", jobId).maybeSingle();
    if (error) throw new StorageError(`Could not load job: ${error.message}`, "unavailable");
    job = data ? mapJobRow(data as Record<string, unknown>) : null;
  }
  if (!job || job.status === "draft") return null;
  if (!(job.marketplaceVisible && job.status === "open") && !invited && !applied) return null;
  const orgName = publicJob?.orgName ?? (await loadOrganisationBrief(job.orgId))?.name ?? "Employer";
  return { job, orgName };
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

/**
 * Per-job pipeline numbers for job lists and the dashboard. Live mode loads the
 * organisation's applications and pending clarifications once, not per job.
 */
export async function summariseJobs(ctx: EmployerContext, jobs: Job[]): Promise<JobSummary[]> {
  if (dataMode() === "demo") return jobs.map(summariseJob);
  const repo = getHiringRepo();
  const [apps, pending] = await Promise.all([repo.listApplications(ctx.org.id), repo.listClarifications(ctx.org.id, { status: "pending" })]);
  const weekAgo = Date.now() - 7 * 86_400_000;
  return jobs.map((job) => {
    const jobApps = apps.filter((a) => a.jobId === job.id);
    return {
      job,
      applications: jobApps.length,
      counts: outcomeCounts(matchesFor(job, jobApps).values()),
      newLast7d: jobApps.filter((a) => Date.parse(a.appliedAt) >= weekAgo).length,
      shortlisted: jobApps.filter((a) => a.stage === "shortlisted").length,
      pendingClarifications: pending.filter((c) => c.jobId === job.id).length,
    };
  });
}

export interface JobWorkspace {
  job: Job;
  applications: Application[];
  candidates: Candidate[];
  clarifications: ClarificationRequest[];
  interviews: Interview[];
  importJobs: ImportJob[];
  matchingRuns: MatchingRun[];
  matches: Map<string, MatchResult>;
}

/** Everything a job's Overview, Requirements and Import tabs read, in either data mode. */
export async function loadJobWorkspace(ctx: EmployerContext, jobId: string): Promise<JobWorkspace> {
  const job = await getOrgJob(ctx, jobId);
  if (dataMode() === "demo") {
    const state = db();
    return {
      job,
      applications: state.applications.filter((a) => a.jobId === job.id),
      candidates: state.candidates,
      clarifications: state.clarifications.filter((c) => c.jobId === job.id),
      interviews: state.interviews.filter((i) => i.jobId === job.id),
      importJobs: state.importJobs.filter((i) => i.jobId === job.id),
      matchingRuns: state.matchingRuns.filter((r) => r.jobId === job.id),
      matches: getJobMatches(job),
    };
  }
  const repo = getHiringRepo();
  const [applications, clarifications, interviews] = await Promise.all([repo.listApplications(ctx.org.id, { jobId: job.id }), repo.listClarifications(ctx.org.id), repo.listInterviews(ctx.org.id)]);
  const candidateIds = [...new Set(applications.map((a) => a.candidateId))];
  const [candidates, importJobs] = await Promise.all([loadCandidatesByIds(candidateIds), listLiveImportJobs(ctx.org.id, job.id)]);
  return {
    job,
    applications,
    candidates,
    clarifications: clarifications.filter((c) => c.jobId === job.id),
    interviews: interviews.filter((i) => i.jobId === job.id),
    importJobs,
    matchingRuns: [],
    matches: matchesFor(job, applications),
  };
}

/** Rows for the applications table on the live site, limited to what this member can see. */
export async function loadApplicationsSource(ctx: EmployerContext, jobId?: string): Promise<ApplicationsSource> {
  const repo = getHiringRepo();
  const jobs = await listOrgJobs(ctx);
  const visible = new Set(jobs.map((j) => j.id));
  const [applications, clarifications] = await Promise.all([repo.listApplications(ctx.org.id, jobId ? { jobId } : undefined), repo.listClarifications(ctx.org.id, { status: "pending" })]);
  const own = applications.filter((a) => visible.has(a.jobId));
  const candidateIds = [...new Set(own.map((a) => a.candidateId))];
  const [candidates, importJobsRaw] = await Promise.all([loadCandidatesByIds(candidateIds), listLiveImportJobs(ctx.org.id, jobId)]);
  const importJobs = importJobsRaw.filter((row) => visible.has(row.jobId));
  return { jobs, candidates, applications: own, clarifications, shortlists: [], importJobs };
}

export interface CandidateJobSearch {
  jobs: PublicJob[];
  appliedJobIds: Set<string>;
}

/** Open, searchable jobs for a candidate (minus organisations they hid) and the jobs they already applied to. */
export async function loadCandidateJobSearch(candidate: Candidate): Promise<CandidateJobSearch> {
  const hidden = new Set(candidate.marketplace.hiddenOrgIds);
  if (dataMode() === "demo") {
    const state = db();
    return {
      jobs: (await listPublicJobs()).filter((p) => !hidden.has(p.job.orgId)),
      appliedJobIds: new Set(state.applications.filter((a) => a.candidateId === candidate.id).map((a) => a.jobId)),
    };
  }
  const sb = await userClient();
  const [jobs, own] = await Promise.all([listPublicJobs(), sb.from("applications").select("job_id").eq("candidate_id", candidate.id)]);
  if (own.error) throw new StorageError(`Could not load your applications: ${own.error.message}`, "unavailable");
  return {
    jobs: jobs.filter((p) => !hidden.has(p.job.orgId)),
    appliedJobIds: new Set((own.data ?? []).map((r) => String((r as { job_id: string }).job_id))),
  };
}

export interface LiveDashboard {
  source: DashboardSource;
  candidateNames: Map<string, string>;
  userNames: Map<string, string>;
}

/** Dashboard rows for the live site, read with the signed-in member's access. */
export async function loadDashboardSource(ctx: EmployerContext): Promise<LiveDashboard> {
  const repo = getHiringRepo();
  const sb = await userClient();
  const [jobs, applications, clarifications, interviews, logResult] = await Promise.all([
    listOrgJobs(ctx),
    repo.listApplications(ctx.org.id),
    repo.listClarifications(ctx.org.id),
    repo.listInterviews(ctx.org.id),
    // Audit history is visible to members who manage the team; others simply see no recent activity.
    sb.from("audit_logs").select("*").eq("org_id", ctx.org.id).order("at", { ascending: false }).limit(8),
  ]);
  const visible = new Set(jobs.map((j) => j.id));
  const { data: logRows } = logResult;
  const auditLogs: AuditLog[] = (logRows ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      id: String(row.id),
      orgId: row.org_id ? String(row.org_id) : undefined,
      actorId: row.actor_id ? String(row.actor_id) : "system",
      action: String(row.action),
      targetType: String(row.target_type),
      targetId: String(row.target_id),
      detail: row.detail ? String(row.detail) : undefined,
      at: String(row.at),
    } as AuditLog;
  });
  const own = applications.filter((a) => visible.has(a.jobId));
  const candidateIds = [...new Set([...own.map((a) => a.candidateId), ...clarifications.map((c) => c.candidateId), ...interviews.map((i) => i.candidateId)])];
  const candidates = await loadCandidatesByIds(candidateIds);
  const actorIds = [...new Set([...auditLogs.map((l) => l.actorId), ...clarifications.map((c) => c.createdBy)].filter((id) => id && id !== "system" && id !== "autopilot"))];
  const { data: profiles } = actorIds.length ? await sb.from("profiles").select("id, name").in("id", actorIds) : { data: [] };
  return {
    source: {
      jobs,
      applications: own,
      clarifications: clarifications.filter((c) => visible.has(c.jobId)),
      interviews: interviews.filter((i) => visible.has(i.jobId)),
      auditLogs,
    },
    candidateNames: new Map(candidates.map((c) => [c.id, c.fullName])),
    userNames: new Map((profiles ?? []).map((p) => [String((p as { id: string }).id), String((p as { name: string }).name)])),
  };
}

export interface ApplicationReview {
  application: Application;
  job: Job;
  candidate: Candidate;
  match: MatchResult;
  clarifications: ClarificationRequest[];
  interviews: Interview[];
  /** This candidate's other applications to the same organisation, with job titles. */
  otherApplications: { application: Application; jobTitle: string }[];
  /** Team members who can be named as interviewers. */
  members: { id: string; name: string }[];
}

/** One application with everything the employer review page shows. 404s when the member cannot see it. */
export async function loadApplicationReview(ctx: EmployerContext, applicationId: string): Promise<ApplicationReview> {
  if (dataMode() === "demo") {
    const state = db();
    const application = state.applications.find((a) => a.id === applicationId);
    if (!application) notFound();
    const job = assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === application.jobId),
    );
    const candidate = state.candidates.find((c) => c.id === application.candidateId);
    if (!candidate) notFound();
    return {
      application,
      job,
      candidate,
      match: getMatch(job, application.id)!,
      clarifications: state.clarifications.filter((c) => c.applicationId === application.id),
      interviews: state.interviews.filter((i) => i.applicationId === application.id),
      otherApplications: state.applications
        .filter((a) => a.candidateId === candidate.id && a.orgId === ctx.org.id && a.id !== application.id)
        .map((a) => ({ application: a, jobTitle: state.jobs.find((j) => j.id === a.jobId)?.title ?? "Job" })),
      members: state.members.filter((m) => m.orgId === ctx.org.id).map((m) => ({ id: m.userId, name: demoUserName(m.userId) })),
    };
  }
  const repo = getHiringRepo();
  const application = await repo.getApplication(ctx.org.id, applicationId);
  if (!application) notFound();
  const job = assertJobAccess(ctx, (await repo.getJob(ctx.org.id, application.jobId)) ?? undefined);
  const candidate = await attachCandidatePhoto(await repo.getCandidate(application.candidateId));
  if (!candidate) notFound();
  const [clarifications, interviews, candidateApps, jobs, members] = await Promise.all([
    repo.listClarifications(ctx.org.id, { applicationId: application.id }),
    repo.listInterviews(ctx.org.id, { applicationId: application.id }),
    repo.listApplications(ctx.org.id, { candidateId: candidate.id }),
    listOrgJobs(ctx),
    listOrgMembers(ctx.org.id),
  ]);
  const titles = new Map(jobs.map((j) => [j.id, j.title]));
  return {
    application,
    job,
    candidate,
    match: matchApplication(job, application),
    clarifications,
    interviews,
    otherApplications: candidateApps.filter((a) => a.id !== application.id && titles.has(a.jobId)).map((a) => ({ application: a, jobTitle: titles.get(a.jobId) ?? "Job" })),
    members,
  };
}

/** Members of an organisation with display names, read with the signed-in member's access. */
export async function listOrgMembers(orgId: string): Promise<{ id: string; name: string }[]> {
  const sb = await userClient();
  const { data: rows, error } = await sb.from("org_members").select("user_id").eq("org_id", orgId);
  if (error) throw new StorageError(`Could not load team members: ${error.message}`, "unavailable");
  const ids = (rows ?? []).map((r) => String((r as { user_id: string }).user_id));
  if (!ids.length) return [];
  const { data: profiles } = await sb.from("profiles").select("id, name").in("id", ids);
  const names = new Map((profiles ?? []).map((p) => [String((p as { id: string }).id), String((p as { name: string }).name)]));
  return ids.map((id) => ({ id, name: names.get(id) ?? "Team member" }));
}

/** The application and applicant behind a file download, or null when this member may not see them. */
export async function findViewableApplication(ctx: EmployerContext, applicationId: string): Promise<{ application: Application; candidate: Candidate | null } | null> {
  if (dataMode() === "demo") {
    const state = db();
    const application = state.applications.find((a) => a.id === applicationId && a.orgId === ctx.org.id);
    if (
      !application ||
      !canSeeJob(
        ctx,
        state.jobs.find((j) => j.id === application.jobId),
      )
    )
      return null;
    return { application, candidate: state.candidates.find((c) => c.id === application.candidateId) ?? null };
  }
  const repo = getHiringRepo();
  const application = await repo.getApplication(ctx.org.id, applicationId);
  if (!application) return null;
  const job = await repo.getJob(ctx.org.id, application.jobId);
  if (!canSeeJob(ctx, job ?? undefined)) return null;
  return { application, candidate: await attachCandidatePhoto(await repo.getCandidate(application.candidateId)) };
}

/** Records that a member opened an applicant's private file. */
export async function logApplicantFileAccess(ctx: EmployerContext, candidateId: string, what: string) {
  if (dataMode() === "demo") {
    const state = db();
    state.dataAccessLogs.unshift({ id: newId("dal"), orgId: ctx.org.id, actorId: ctx.user.id, candidateId, purpose: "application_review", at: new Date().toISOString() });
    commit();
    return;
  }
  await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: "candidate.file_viewed", targetType: "candidate", targetId: candidateId, detail: what });
}

/**
 * A candidate's own applications with job, employer, open questions and the next
 * interview. Live mode reads the candidate's rows under their own access; job
 * titles and employer names come from a service read limited to those jobs,
 * because candidates cannot read the jobs table (closed jobs leave the public view).
 */
export async function loadCandidateApplicationRows(candidate: Candidate): Promise<CandidateApplicationRow[]> {
  if (dataMode() === "demo") return candidateApplications(candidate);
  const sb = await userClient();
  const [apps, clar, ivs] = await Promise.all([
    sb.from("applications").select("*").eq("candidate_id", candidate.id),
    sb.from("clarification_requests").select("*").eq("candidate_id", candidate.id).eq("status", "pending"),
    sb.from("interviews").select("*").eq("candidate_id", candidate.id),
  ]);
  for (const r of [apps, clar, ivs]) if (r.error) throw new StorageError(`Could not load your applications: ${r.error.message}`, "unavailable");
  const applications = (apps.data ?? []).map((r) => mapApplicationRow(r as Record<string, unknown>));
  if (!applications.length) return [];
  const clarifications = (clar.data ?? []).map((r) => mapClarificationRow(r as Record<string, unknown>));
  const interviews = (ivs.data ?? []).map((r) => mapInterviewRow(r as Record<string, unknown>));
  const jobIds = [...new Set(applications.map((a) => a.jobId))];
  const { data: jobRows, error: jobErr } = await serviceClient().from("jobs").select("id, title, location, org_id, organisations(name)").in("id", jobIds);
  if (jobErr) throw new StorageError(`Could not load job details: ${jobErr.message}`, "unavailable");
  const jobs = new Map(
    (jobRows ?? []).map((r) => {
      const row = r as { id: string; title: string; location: { label?: string } | null; organisations: { name?: string } | { name?: string }[] | null };
      const org = Array.isArray(row.organisations) ? row.organisations[0] : row.organisations;
      return [row.id, { title: row.title, location: row.location?.label ?? "", orgName: org?.name ?? "Employer" }];
    }),
  );
  const now = Date.now();
  return applications
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((a) => {
      const job = jobs.get(a.jobId);
      const interview = interviews
        .filter((i) => i.applicationId === a.id && (i.status === "proposed" || i.status === "confirmed" || i.status === "reschedule_requested") && Date.parse(i.scheduledAt) > now)
        .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))[0];
      return {
        id: a.id,
        jobId: a.jobId,
        jobTitle: job?.title ?? "Job",
        orgName: job?.orgName ?? "Employer",
        location: job?.location ?? "",
        stage: a.stage,
        appliedAt: a.appliedAt,
        updatedAt: a.updatedAt,
        pendingQuestions: clarifications.filter((c) => c.applicationId === a.id).length,
        nextInterview: interview
          ? {
              id: interview.id,
              at: interview.scheduledAt,
              timezone: interview.timezone,
              format: interview.format,
              status: interview.status,
              location: interview.locationOrLink,
              durationMinutes: interview.durationMinutes,
            }
          : undefined,
      };
    });
}

/** The organisation's latest invoices (visible to members with billing access under row level security). */
export async function loadLiveInvoices(orgId: string): Promise<Invoice[]> {
  const sb = await userClient();
  const { data, error } = await sb.from("invoices").select("*").eq("org_id", orgId).order("issued_at", { ascending: false }).limit(12);
  if (error) throw new StorageError(`Could not load invoices: ${error.message}`, "unavailable");
  return (data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      id: String(row.id),
      orgId: String(row.org_id),
      amount: Number(row.amount),
      currency: String(row.currency),
      status: row.status as Invoice["status"],
      periodLabel: String(row.period_label),
      issuedAt: String(row.issued_at),
      provider: row.provider as Invoice["provider"],
    };
  });
}

/**
 * What a private applicant status link shows. The signed token is the
 * authorisation, so live mode reads with the service client, scoped to that
 * one application.
 */
export async function loadStatusLink(applicationId: string): Promise<{ application: Application; jobTitle: string; orgName: string; clarifications: ClarificationRequest[] } | null> {
  if (dataMode() === "demo") {
    const state = db();
    const application = state.applications.find((a) => a.id === applicationId);
    if (!application) return null;
    return {
      application,
      jobTitle: state.jobs.find((j) => j.id === application.jobId)?.title ?? "Job",
      orgName: state.organisations.find((o) => o.id === application.orgId)?.name ?? "Employer",
      clarifications: state.clarifications.filter((c) => c.applicationId === application.id),
    };
  }
  const sb = serviceClient();
  const { data: appRow, error } = await sb.from("applications").select("*").eq("id", applicationId).maybeSingle();
  if (error) throw new StorageError(`Could not load the application: ${error.message}`, "unavailable");
  if (!appRow) return null;
  const application = mapApplicationRow(appRow as Record<string, unknown>);
  const [{ data: job }, { data: org }, { data: clars }] = await Promise.all([
    sb.from("jobs").select("title").eq("id", application.jobId).maybeSingle(),
    sb.from("organisations").select("name").eq("id", application.orgId).maybeSingle(),
    sb.from("clarification_requests").select("*").eq("application_id", application.id),
  ]);
  return {
    application,
    jobTitle: job ? String((job as { title: string }).title) : "Job",
    orgName: org ? String((org as { name: string }).name) : "Employer",
    clarifications: (clars ?? []).map((r) => mapClarificationRow(r as Record<string, unknown>)),
  };
}

/** The slice of hiring data the candidate side of the app reads, shaped like the demo store. */
export interface CandidateSnapshot {
  jobs: Job[];
  organisations: { id: string; name: string }[];
  applications: Application[];
  clarifications: ClarificationRequest[];
  interviews: Interview[];
  candidateInvitations: CandidateInvitation[];
  dataAccessLogs: DataAccessLog[];
  deletionRequests: { userId: string; status: string }[];
}

/**
 * Everything the mobile API's candidate endpoints read for one candidate. Demo
 * mode returns the demo store; live mode reads the candidate's own rows, plus
 * open adverts and the jobs they applied to or were invited to.
 */
export async function loadCandidateSnapshot(candidate: Candidate, userId: string): Promise<CandidateSnapshot> {
  if (dataMode() === "demo") return db();
  const sb = await userClient();
  const [apps, clar, ivs, invs, dels, adverts] = await Promise.all([
    sb.from("applications").select("*").eq("candidate_id", candidate.id),
    sb.from("clarification_requests").select("*").eq("candidate_id", candidate.id),
    sb.from("interviews").select("*").eq("candidate_id", candidate.id),
    sb.from("candidate_invitations").select("*").eq("candidate_id", candidate.id),
    sb.from("deletion_requests").select("user_id, status").eq("user_id", userId),
    listPublicJobs(),
  ]);
  for (const r of [apps, clar, ivs, invs]) if (r.error) throw new StorageError(`Could not load your hiring data: ${r.error.message}`, "unavailable");
  const applications = (apps.data ?? []).map((r) => mapApplicationRow(r as Record<string, unknown>));
  const candidateInvitations = (invs.data ?? []).map((r) => mapInvitationRow(r as Record<string, unknown>));
  const jobs = new Map(adverts.map((p) => [p.job.id, p.job]));
  const orgs = new Map(adverts.map((p) => [p.job.orgId, p.orgName]));
  const missing = [...new Set([...applications.map((a) => a.jobId), ...candidateInvitations.map((i) => i.jobId)])].filter((id) => !jobs.has(id));
  if (missing.length) {
    // Jobs this candidate applied or was invited to, even after they close. Read only those ids.
    const { data } = await serviceClient().from("jobs").select("*, organisations(name)").in("id", missing);
    for (const r of data ?? []) {
      const row = r as Record<string, unknown> & { organisations?: { name?: string } | null };
      const job = mapJobRow(row);
      jobs.set(job.id, job);
      orgs.set(job.orgId, row.organisations?.name ?? "Employer");
    }
  }
  return {
    jobs: [...jobs.values()],
    organisations: [...orgs].map(([id, name]) => ({ id, name })),
    applications,
    clarifications: (clar.data ?? []).map((r) => mapClarificationRow(r as Record<string, unknown>)),
    interviews: (ivs.data ?? []).map((r) => mapInterviewRow(r as Record<string, unknown>)),
    candidateInvitations,
    dataAccessLogs: [],
    deletionRequests: (dels.data ?? []).map((r) => ({ userId: String((r as { user_id: string }).user_id), status: String((r as { status: string }).status) })),
  };
}
