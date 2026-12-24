import "server-only";
import { publicApplicationUrl } from "@/lib/jobs/public-link";
import { screeningBrief } from "@/lib/matching/screening-brief";
import { z } from "zod";
import type { EvidenceSource } from "@/lib/domain/types";
import type {
  ApplicationListResponse,
  EmployerApplicationDetail,
  EmployerDashboard,
  EmployerInterviewItem,
  EmployerInterviewsResponse,
  EmployerJobDetail,
  EmployerJobSummary,
  OkResponse,
  RequestClarificationResponse,
} from "@/lib/api/contracts";
import { ARRANGEMENT_LABELS, CRITERION_STATUS_LABELS, CRITERION_TYPE_LABELS, formatEmploymentTypes, ESSENTIAL_LABELS, SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import type { Interview } from "@/lib/domain/types";
import { missingKey } from "@/lib/matching/evaluate";
import { formatSalaryRange } from "@/lib/matching/units";
import { addNote, addToShortlist, moveApplicationStage, sendClarifications } from "@/server/actions/applications";
import { scheduleInterview } from "@/server/actions/interviews";
import { requireEmployer, type EmployerContext } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { getOrgJob, listOrgJobs, loadApplicationReview, loadApplicationsSource, loadDashboardSource, summariseJobs } from "@/server/queries/hiring-data";
import { db } from "@/server/demo/store";
import { queryApplications } from "@/server/queries/applications";
import { candidateName as demoCandidateName, dashboardData, userName as demoUserName, type JobSummary } from "@/server/queries/employer";
import { clarificationAllowance } from "@/server/services/clarifications";
import { getMatch } from "@/server/services/matching";
import { notFound, parseBody, parseQuery, unwrap } from "../http";
import { interviewSummary } from "../mappers";
import { route, type ApiContext } from "../router";
import { capabilities } from "./auth";

const STAGES = ["applied", "screening", "clarification", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"] as const;
const CALENDAR_NOTE = "Calendar sync isn't connected. Times are tracked in Matchbase only; nothing is added to anyone's calendar.";

function jobSummary(s: JobSummary): EmployerJobSummary {
  return {
    id: s.job.id,
    title: s.job.title,
    shareUrl: publicApplicationUrl(s.job.slug),
    status: s.job.status,
    location: s.job.location.label,
    employmentTypeLabel: formatEmploymentTypes(s.job.employmentTypes),
    applications: s.applications,
    newLast7d: s.newLast7d,
    meets: s.counts.meets,
    missingInfo: s.counts.insufficient_info,
    needsReview: s.counts.needs_review,
    doesNotMeet: s.counts.does_not_meet,
    shortlisted: s.shortlisted,
    pendingClarifications: s.pendingClarifications,
    createdAt: s.job.createdAt,
  };
}

/** Display names for one request: live mode loads them once, demo reads the store. */
interface Names {
  candidate: (id: string) => string;
  user: (id: string) => string;
  job: (id: string) => string;
}

async function namesFor(ctx: EmployerContext): Promise<Names & { live: Awaited<ReturnType<typeof loadDashboardSource>> | null }> {
  if (dataMode() === "demo") {
    return { live: null, candidate: demoCandidateName, user: demoUserName, job: (id) => db().jobs.find((j) => j.id === id)?.title ?? "Job" };
  }
  const live = await loadDashboardSource(ctx);
  const titles = new Map(live.source.jobs.map((j) => [j.id, j.title]));
  return {
    live,
    candidate: (id) => live.candidateNames.get(id) ?? "Candidate",
    user: (id) => (id === "system" || id === "autopilot" ? "Autopilot" : (live.userNames.get(id) ?? "Team member")),
    job: (id) => titles.get(id) ?? "Job",
  };
}

const EVIDENCE_SOURCE_TEXT: Record<EvidenceSource, string> = {
  self_reported: "Self-reported",
  resume_extracted: "From resume",
  clarification: "Answered a question",
  evidence_uploaded: "Evidence uploaded",
  employer_confirmed: "Confirmed by employer",
  verified: "Verified",
};

function interviewItem(names: Names, i: Interview): EmployerInterviewItem {
  return {
    ...interviewSummary(i),
    applicationId: i.applicationId,
    candidateName: names.candidate(i.candidateId),
    jobTitle: names.job(i.jobId),
    calendarSync: i.calendarSync,
  };
}

/** Tenant isolation and hiring-manager scoping: other organisations' jobs look exactly like missing ones. */
async function loadJob(ctx: EmployerContext, jobId: string) {
  try {
    return await getOrgJob(ctx, jobId);
  } catch (err) {
    if (err instanceof Error && /NEXT_HTTP_ERROR_FALLBACK|notFound|NEXT_NOT_FOUND/.test(err.message + String((err as { digest?: string }).digest ?? ""))) throw notFound("Job not found.");
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Dashboard & jobs
// ---------------------------------------------------------------------------

const dashboardQuery = z.object({
  days: z.coerce
    .number()
    .refine((d) => [7, 30, 90, 365].includes(d), "Choose 7, 30, 90 or 365 days.")
    .default(90),
  jobId: z.string().max(64).optional(),
});

/** Same numbers as the web dashboard (shared dashboardData query). */
async function dashboard(c: ApiContext): Promise<EmployerDashboard> {
  const ctx = await requireEmployer();
  const { days, jobId } = parseQuery(c.query, dashboardQuery);
  if (jobId) await loadJob(ctx, jobId);
  const names = await namesFor(ctx);
  const d = dashboardData(ctx, { jobId, days }, names.live?.source);
  const jobTitle = names.job;
  return {
    orgName: ctx.org.name,
    isDemo: ctx.org.isDemo,
    periodDays: days,
    totals: d.totals,
    funnel: d.funnel.map((f) => ({ stage: f.stage, label: STAGE_LABELS[f.stage], count: f.count })),
    pendingClarifications: d.pendingClar.map((c) => ({
      id: c.id,
      applicationId: c.applicationId,
      candidateName: names.candidate(c.candidateId),
      question: c.question,
      jobTitle: jobTitle(c.jobId),
      dueAt: c.dueAt,
    })),
    upcomingInterviews: d.interviews.map((i) => interviewItem(names, i)),
    openJobs: (
      await summariseJobs(
        ctx,
        d.scoped.filter((j) => j.status === "open"),
      )
    )
      .sort((a, b) => b.applications - a.applications)
      .map(jobSummary),
  };
}

const jobsQuery = z.object({
  status: z.enum(["all", "open", "draft", "paused", "closed"]).default("all"),
  q: z.string().trim().max(100).optional(),
});

async function listJobs(c: ApiContext): Promise<{ items: EmployerJobSummary[] }> {
  const ctx = await requireEmployer();
  const { status, q } = parseQuery(c.query, jobsQuery);
  const needle = q?.toLowerCase();
  const jobs = (await listOrgJobs(ctx))
    .filter((j) => status === "all" || j.status === status)
    .filter((j) => !needle || `${j.title} ${j.department} ${j.location.label} ${j.reference ?? ""}`.toLowerCase().includes(needle))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const items = (await summariseJobs(ctx, jobs)).map(jobSummary);
  return { items };
}

async function jobDetail(c: ApiContext): Promise<EmployerJobDetail> {
  const ctx = await requireEmployer();
  const job = await loadJob(ctx, c.params.id);
  const [summary] = await summariseJobs(ctx, [job]);
  return {
    job: {
      ...jobSummary(summary),
      department: job.department,
      description: job.description,
      salaryLabel: job.salary ? formatSalaryRange(job.salary) : "Pay not listed",
      weeklyHoursLabel: job.weeklyHours ? `${job.weeklyHours.min}–${job.weeklyHours.max} hrs/wk` : "Hours not listed",
      arrangementLabel: ARRANGEMENT_LABELS[job.arrangement],
      requirementsVersion: job.requirementsVersion,
      requirements: [...job.requirements]
        .sort((a, b) => a.order - b.order)
        .map((r) => ({ id: r.id, label: r.label, kind: r.kind, weight: r.weight, typeLabel: CRITERION_TYPE_LABELS[r.spec.type], rationale: r.rationale ?? null })),
    },
  };
}

const applicationsQuery = z.object({
  essential: z.enum(["meets", "does_not_meet", "insufficient_info", "needs_review"]).optional(),
  stage: z.enum(STAGES).optional(),
  q: z.string().trim().max(100).optional(),
  missing: z.enum(["1", "true"]).optional(),
  shortlistId: z.string().max(64).optional(),
  sort: z.enum(["score", "recent", "name", "missing"]).default("score"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
});

/** Server-side filtering, sorting and pagination (at most 50 rows per page) over the shared applications query. */
async function jobApplications(c: ApiContext): Promise<ApplicationListResponse> {
  const ctx = await requireEmployer("applications:view");
  const job = await loadJob(ctx, c.params.id);
  const f = parseQuery(c.query, applicationsQuery);
  const source = dataMode() === "demo" ? undefined : await loadApplicationsSource(ctx, job.id);
  const result = queryApplications(
    ctx,
    {
      jobId: job.id,
      q: f.q || undefined,
      essential: f.essential,
      stage: f.stage,
      missingOnly: !!f.missing,
      shortlistId: f.shortlistId,
      sort: f.sort,
      page: 1,
      pageSize: f.pageSize,
    },
    source,
  );
  const start = (f.page - 1) * f.pageSize;
  return {
    items: result.allRows.slice(start, start + f.pageSize).map((r) => ({
      id: r.id,
      candidateName: r.candidateName,
      location: r.location,
      headline: r.headline,
      stage: r.stage,
      stageLabel: STAGE_LABELS[r.stage],
      essential: r.essential,
      essentialLabel: ESSENTIAL_LABELS[r.essential],
      score: r.score,
      coverage: r.coverage,
      missingCount: r.missingCount,
      firstMissing: r.firstMissing ?? null,
      summary: r.summary,
      appliedAt: r.appliedAt,
      pendingClarifications: r.pendingClarifications,
      markedForReview: r.markedForReview,
      overridden: r.overridden,
    })),
    page: f.page,
    pageSize: f.pageSize,
    total: result.total,
    hasMore: start + f.pageSize < result.total,
    facets: result.facets,
  };
}

// ---------------------------------------------------------------------------
// Application review
// ---------------------------------------------------------------------------

async function applicationDetail(c: ApiContext): Promise<EmployerApplicationDetail> {
  const ctx = await requireEmployer("applications:view");
  let review: Awaited<ReturnType<typeof loadApplicationReview>>;
  try {
    review = await loadApplicationReview(ctx, c.params.id);
  } catch (err) {
    if (err instanceof Error && /NEXT_HTTP_ERROR_FALLBACK|notFound/.test(err.message + String((err as { digest?: string }).digest ?? ""))) throw notFound("Application not found.");
    throw err;
  }
  const { application: app, job, candidate: cand, match } = review;
  const memberNames = new Map(review.members.map((m) => [m.id, m.name]));
  const userName = (id: string) => (id === "system" || id === "autopilot" ? "Autopilot" : (memberNames.get(id) ?? (dataMode() === "demo" ? demoUserName(id) : "Team member")));
  const names: Names = { candidate: () => cand.fullName, user: userName, job: () => job.title };
  const clarifications = review.clarifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const asked = new Set(clarifications.filter((x) => x.status === "pending" || x.status === "answered").map((x) => missingKey(x)));
  const can = capabilities(ctx);
  return {
    id: app.id,
    jobId: job.id,
    jobTitle: job.title,
    stage: app.stage,
    stageLabel: STAGE_LABELS[app.stage],
    sourceLabel: SOURCE_CHANNEL_LABELS[app.source],
    appliedAt: app.appliedAt,
    markedForReview: app.markedForReview,
    candidate: { id: cand.id, name: cand.fullName, headline: cand.headline, location: cand.location.label, email: cand.email, phone: cand.phone ?? null, isDemo: cand.isDemo },
    match: {
      essential: match.essential,
      essentialLabel: ESSENTIAL_LABELS[match.essential],
      preferenceScore: match.preferenceScore,
      preferenceCoverage: match.preferenceCoverage,
      summary: match.summary,
      brief: screeningBrief(match),
      compromises: match.compromises,
      requirementsVersion: match.requirementsVersion,
      criteria: match.criteria.map((cr) => ({
        requirementId: cr.requirementId,
        label: cr.label,
        kind: cr.kind,
        weight: cr.weight,
        status: cr.status,
        statusLabel: CRITERION_STATUS_LABELS[cr.status],
        score: cr.score,
        explanation: cr.explanation,
        evidence: cr.evidence ? { source: cr.evidence.source, sourceLabel: EVIDENCE_SOURCE_TEXT[cr.evidence.source], detail: cr.evidence.detail } : null,
        compromise: cr.compromise ?? null,
      })),
    },
    missing: match.missing.map((m) => ({ key: missingKey(m), question: m.question, reason: m.reason, alreadyAsked: asked.has(missingKey(m)) })),
    clarificationAllowance: await clarificationAllowance(cand.id),
    clarifications: clarifications.map((x) => ({
      id: x.id,
      question: x.question,
      status: x.status,
      askedBy: x.createdBy === "autopilot" ? "Autopilot" : userName(x.createdBy),
      createdAt: x.createdAt,
      dueAt: x.dueAt,
      answer: x.response ? (typeof x.response.value === "boolean" ? (x.response.value ? "Yes" : "No") : String(x.response.value)) : null,
      answeredAt: x.response?.answeredAt ?? null,
      outcomeChange: x.outcomeChange
        ? { before: x.outcomeChange.before, after: x.outcomeChange.after, beforeLabel: ESSENTIAL_LABELS[x.outcomeChange.before], afterLabel: ESSENTIAL_LABELS[x.outcomeChange.after] }
        : null,
    })),
    notes: app.notes.map((n) => ({ id: n.id, body: n.body, author: userName(n.authorId), at: n.at })),
    history: [...app.stageHistory].reverse().map((h) => ({ stage: h.to, label: STAGE_LABELS[h.to], by: h.by === "system" ? "System" : userName(h.by), at: h.at, note: h.note ?? null })),
    interviews: review.interviews.map((i) => interviewItem(names, i)),
    override: app.override ? { decision: app.override.decision, reason: app.override.reason, by: userName(app.override.by), at: app.override.at } : null,
    stages: ctx.org.settings.pipelineStages.map((s) => ({ id: s.id, label: s.label, sensitive: s.sensitive, allowed: can.moveStage && (!s.sensitive || can.moveSensitiveStage) })),
    interviewers: review.members,
    // Shortlists are still recorded by the demo store only.
    shortlists:
      dataMode() === "demo"
        ? db()
            .shortlists.filter((s) => s.orgId === ctx.org.id && (!s.jobId || s.jobId === job.id))
            .map((s) => ({ id: s.id, name: s.name }))
        : [],
    timezone: ctx.org.settings.timezone,
    can,
  };
}

const clarifySchema = z.object({ keys: z.array(z.string().min(1).max(200)).min(1, "Choose at least one question to send.").max(20) });

async function requestClarification(c: ApiContext): Promise<RequestClarificationResponse> {
  const { keys } = await parseBody(c.req, clarifySchema);
  return unwrap(await sendClarifications(c.params.id, keys))!;
}

const stageSchema = z.object({ stage: z.enum(STAGES), note: z.string().trim().max(500).optional() });

async function moveStage(c: ApiContext): Promise<{ moved: number }> {
  const { stage, note } = await parseBody(c.req, stageSchema);
  return unwrap(await moveApplicationStage([c.params.id], stage, note))!;
}

const shortlistSchema = z
  .object({ shortlistId: z.string().min(1).max(64).optional(), newName: z.string().trim().min(2, "Name the shortlist.").max(80).optional() })
  .refine((v) => v.shortlistId || v.newName, "Choose a shortlist or name a new one.");

async function shortlist(c: ApiContext): Promise<{ shortlistId: string }> {
  const { shortlistId, newName } = await parseBody(c.req, shortlistSchema);
  return unwrap(await addToShortlist([c.params.id], shortlistId ?? null, newName))!;
}

const noteSchema = z.object({ body: z.string().trim().min(1, "Write a note first.").max(2000) });

async function note(c: ApiContext): Promise<OkResponse> {
  const { body } = await parseBody(c.req, noteSchema);
  unwrap(await addNote(c.params.id, body));
  return { ok: true, message: "Note added. Notes are private to your organisation." };
}

const interviewSchema = z.object({
  local: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use YYYY-MM-DDTHH:mm."),
  durationMinutes: z.number().int().min(10).max(480),
  format: z.enum(["video", "phone", "onsite"]),
  locationOrLink: z.string().trim().min(2, "Add a location, phone number or meeting link.").max(300),
  interviewerIds: z.array(z.string().max(64)).min(1, "Choose at least one interviewer.").max(8),
});

async function schedule(c: ApiContext): Promise<{ id: string; message: string }> {
  const body = await parseBody(c.req, interviewSchema);
  const res = unwrap(await scheduleInterview(c.params.id, body))!;
  return { id: res.id, message: "Interview proposed. The candidate was notified in the app; no calendar invite or email was sent." };
}

async function listInterviews(): Promise<EmployerInterviewsResponse> {
  const ctx = await requireEmployer("applications:view");
  const names = await namesFor(ctx);
  const jobs = new Set((await listOrgJobs(ctx)).map((j) => j.id));
  const all = (names.live ? names.live.source.interviews : db().interviews.filter((i) => i.orgId === ctx.org.id)).filter((i) => jobs.has(i.jobId));
  const open = (i: Interview) => i.status !== "completed" && i.status !== "cancelled";
  const cutoff = Date.now() - 2 * 3_600_000;
  return {
    attention: all.filter((i) => i.status === "reschedule_requested").map((i) => interviewItem(names, i)),
    upcoming: all
      .filter((i) => open(i) && i.status !== "reschedule_requested" && Date.parse(i.scheduledAt) >= cutoff)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .map((i) => interviewItem(names, i)),
    past: all
      .filter((i) => !open(i) || Date.parse(i.scheduledAt) < cutoff)
      .filter((i) => i.status !== "reschedule_requested")
      .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))
      .slice(0, 20)
      .map((i) => interviewItem(names, i)),
    calendarNote: CALENDAR_NOTE,
  };
}

/** Every employer endpoint first requires an organisation membership, so candidates get 403 before any input is read. */
export const employerRoutes = [
  route("GET", "/employer/dashboard", dashboard),
  route("GET", "/employer/jobs", listJobs),
  route("GET", "/employer/jobs/:id", jobDetail),
  route("GET", "/employer/jobs/:id/applications", jobApplications),
  route("GET", "/employer/applications/:id", applicationDetail),
  route("POST", "/employer/applications/:id/clarifications", requestClarification),
  route("POST", "/employer/applications/:id/stage", moveStage),
  route("POST", "/employer/applications/:id/shortlist", shortlist),
  route("POST", "/employer/applications/:id/notes", note),
  route("POST", "/employer/applications/:id/interviews", schedule),
  route("GET", "/employer/interviews", listInterviews),
].map((r) => ({
  ...r,
  handler: async (c: ApiContext) => {
    await requireEmployer();
    return r.handler(c);
  },
}));
