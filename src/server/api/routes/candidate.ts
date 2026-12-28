import "server-only";
import { publicApplicationUrl } from "@/lib/jobs/public-link";
import { z } from "zod";
import type {
  AvailabilityResponse,
  CandidateApplication,
  CandidateDashboard,
  CandidateInbox,
  CandidateInterviewItem,
  CandidateInvitationItem,
  CandidateJobDetail,
  CandidateProfile,
  CandidateStatus,
  ClarificationItem,
  ClarificationsResponse,
  ApplyResponse,
  JobListItem,
  JobListResponse,
  MarketplaceMode,
  OkResponse,
  PrivacyResponse,
  TwoWayFit,
  UpdateAvailabilityResponse,
} from "@/lib/api/contracts";
import { freshness } from "@/lib/domain/freshness";
import { ARRANGEMENT_LABELS, CANDIDATE_STAGE, CRITERION_STATUS_LABELS, formatEmploymentTypes, SEARCH_STATUS_LABELS } from "@/lib/domain/labels";
import { summariseAvailability, totalAvailableHours } from "@/lib/domain/time";
import type { Candidate, ConsentType, Job, PipelineStage } from "@/lib/domain/types";
import { prefillAnswers } from "@/lib/forms/questions";
import { formatSalaryRange } from "@/lib/matching/units";
import { applyWithProfile } from "@/server/actions/apply";
import {
  answerMyClarification,
  declineMyClarification,
  requestAccountDeletion,
  respondToInvitation,
  setConsent,
  setMarketplaceSettings,
  updateAvailability,
  updateProfileField,
  updateProfileLanguages, updateProfileSkills,
  uploadProfileResume,
  withdrawApplication,
} from "@/server/actions/candidate";
import { respondToInterview } from "@/server/actions/interviews";
import { requireCandidate } from "@/server/auth/session";
import { loadCandidateApplicationRows, loadCandidateSnapshot, type CandidateSnapshot } from "@/server/queries/hiring-data";
import { fitHeadline } from "@/components/candidate/two-way-fit";
import { CANDIDATE_CRITERION_TEXT, jobFit, type CandidateApplicationRow, type JobFit } from "@/server/queries/candidate";
import { jobOpenForApplications } from "@/server/services/applications";
import { ApiError, notFound, parseBody, parseQuery, unwrap } from "../http";
import { interviewSummary } from "../mappers";
import { route, type ApiContext } from "../router";

const ESSENTIAL_ORDER = { meets: 0, insufficient_info: 1, needs_review: 2, does_not_meet: 3 } as const;

function status(stage: PipelineStage): CandidateStatus {
  const s = CANDIDATE_STAGE[stage];
  return { label: s.label, tone: s.tone, hint: s.hint };
}

function orgName(state: CandidateSnapshot, orgId: string) {
  return state.organisations.find((o) => o.id === orgId)?.name ?? "Employer";
}

async function snapshotFor() {
  const { candidate, user } = await requireCandidate();
  return { candidate, user, state: await loadCandidateSnapshot(candidate, user.id) };
}

function toTwoWayFit(fit: JobFit): TwoWayFit {
  return {
    employerSide: {
      essential: fit.employerSide.essential,
      headline: fitHeadline(fit),
      criteria: fit.employerSide.criteria.map((c) => ({
        requirementId: c.requirementId,
        label: c.label,
        essential: c.kind === "essential",
        status: c.status,
        statusLabel: CRITERION_STATUS_LABELS[c.status],
        detail: c.missing[0] ? `You'll be asked: “${c.missing[0].question}”` : CANDIDATE_CRITERION_TEXT[c.status],
      })),
    },
    candidateSide: {
      alignedCount: fit.candidateSide.alignedCount,
      total: fit.candidateSide.dimensions.length,
      summary: fit.candidateSide.summary,
      dimensions: fit.candidateSide.dimensions.map((d) => ({ key: d.key, label: d.label, status: d.status, explanation: d.explanation })),
    },
  };
}

function toJobListItem(state: CandidateSnapshot, job: Job, fit: JobFit, applied: boolean): JobListItem {
  return {
    id: job.id,
    title: job.title,
    orgName: orgName(state, job.orgId),
    location: job.location.label,
    city: job.location.city,
    arrangementLabel: ARRANGEMENT_LABELS[job.arrangement],
    employmentTypeLabel: formatEmploymentTypes(job.employmentTypes),
    salaryLabel: job.salary ? formatSalaryRange(job.salary) : "Pay not listed",
    applied,
    fit: {
      essential: fit.employerSide.essential,
      headline: fitHeadline(fit),
      alignedCount: fit.candidateSide.alignedCount,
      total: fit.candidateSide.dimensions.length,
      summary: fit.candidateSide.summary,
    },
  };
}

function toApplication(state: CandidateSnapshot, a: CandidateApplicationRow): CandidateApplication {
  const next = a.nextInterview ? state.interviews.find((x) => x.id === a.nextInterview!.id) : undefined;
  return {
    id: a.id,
    jobId: a.jobId,
    jobTitle: a.jobTitle,
    orgName: a.orgName,
    location: a.location,
    status: status(a.stage),
    appliedAt: a.appliedAt,
    updatedAt: a.updatedAt,
    pendingQuestions: a.pendingQuestions,
    nextInterview: next ? interviewSummary(next) : null,
    canWithdraw: a.stage !== "closed" && a.stage !== "hired",
  };
}

/** Open, listed jobs the candidate has not hidden the employer of. */
function browsable(state: CandidateSnapshot, candidate: Candidate): Job[] {
  return state.jobs.filter((j) => j.status === "open" && j.marketplaceVisible && !candidate.marketplace.hiddenOrgIds.includes(j.orgId));
}

function recommendFrom(state: CandidateSnapshot, candidate: Candidate, limit = 4) {
  const applied = new Set(state.applications.filter((a) => a.candidateId === candidate.id).map((a) => a.jobId));
  return browsable(state, candidate)
    .filter((j) => !applied.has(j.id))
    .map((job) => ({ job, fit: jobFit(candidate, job) }))
    .filter((r) => r.fit.employerSide.essential !== "does_not_meet" && !r.fit.candidateSide.dimensions.some((d) => d.status === "misaligned" && (d.key === "location" || d.key === "arrangement")))
    .sort((a, b) => ESSENTIAL_ORDER[a.fit.employerSide.essential] - ESSENTIAL_ORDER[b.fit.employerSide.essential] || b.fit.candidateSide.alignedCount - a.fit.candidateSide.alignedCount)
    .slice(0, limit);
}

function marketplaceMode(c: Candidate): MarketplaceMode {
  if (!c.marketplace.discoverable) return "hidden";
  return c.marketplace.paused ? "paused" : "visible";
}

/** Same rule as the web job page: listed open jobs, plus unlisted ones the candidate was invited to or applied for. */
function visibleJob(state: CandidateSnapshot, candidate: Candidate, jobId: string): Job {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job || job.status === "draft") throw notFound("Job not found.");
  const applied = state.applications.some((a) => a.jobId === job.id && a.candidateId === candidate.id);
  const invited = state.candidateInvitations.some((i) => i.jobId === job.id && i.candidateId === candidate.id);
  if (!(job.marketplaceVisible && job.status === "open") && !invited && !applied) throw notFound("Job not found.");
  return job;
}

// ---------------------------------------------------------------------------
// Dashboard & jobs
// ---------------------------------------------------------------------------

async function dashboard(): Promise<CandidateDashboard> {
  const { candidate, user, state } = await snapshotFor();
  const apps = await loadCandidateApplicationRows(candidate);
  const active = apps.filter((a) => a.stage !== "closed" && a.stage !== "hired");
  const pending = state.clarifications.filter((c) => c.candidateId === candidate.id && c.status === "pending");
  const invitations = state.candidateInvitations.filter((i) => i.candidateId === candidate.id && i.status === "pending");
  const av = freshness(candidate.availabilityUpdatedAt, "availability");
  const pay = freshness(candidate.salaryUpdatedAt, "salary");
  const recs = candidate.notificationPrefs.jobRecommendations ? recommendFrom(state, candidate) : [];
  const salary = candidate.preferences.salary;
  return {
    firstName: candidate.preferredName,
    isDemo: user.isDemo,
    counts: { activeApplications: active.length, upcomingInterviews: apps.filter((a) => a.nextInterview).length, pendingQuestions: pending.length, newInvitations: invitations.length },
    firstPendingQuestion: pending[0] ? { orgName: orgName(state, pending[0].orgId), question: pending[0].question } : null,
    marketplace: marketplaceMode(candidate),
    recentApplications: apps.slice(0, 5).map((a) => toApplication(state, a)),
    recommendedJobs: recs.map((r) => toJobListItem(state, r.job, r.fit, false)),
    freshness: {
      availability: { summary: summariseAvailability(candidate.availability), status: av.status, label: av.label },
      pay: { summary: salary ? `${salary.currency} ${salary.amount} per ${salary.period}` : "Not set", status: pay.status, label: pay.label },
    },
  };
}

const jobsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(80).optional(),
  fit: z.enum(["all", "good"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

async function listJobs(c: ApiContext): Promise<JobListResponse> {
  const { candidate, state } = await snapshotFor();
  const f = parseQuery(c.query, jobsQuery);
  const applied = new Set(state.applications.filter((a) => a.candidateId === candidate.id).map((a) => a.jobId));
  const all = browsable(state, candidate);
  const q = f.q?.toLowerCase();
  const rows = all
    .filter((j) => !q || `${j.title} ${j.industry} ${j.description}`.toLowerCase().includes(q))
    .filter((j) => !f.city || j.location.city === f.city)
    .map((job) => ({ job, fit: jobFit(candidate, job) }))
    .filter((r) => f.fit !== "good" || r.fit.employerSide.essential !== "does_not_meet")
    .sort((a, b) => ESSENTIAL_ORDER[a.fit.employerSide.essential] - ESSENTIAL_ORDER[b.fit.employerSide.essential] || b.fit.candidateSide.alignedCount - a.fit.candidateSide.alignedCount);
  const start = (f.page - 1) * f.pageSize;
  return {
    items: rows.slice(start, start + f.pageSize).map((r) => toJobListItem(state, r.job, r.fit, applied.has(r.job.id))),
    page: f.page,
    pageSize: f.pageSize,
    total: rows.length,
    hasMore: start + f.pageSize < rows.length,
    cities: Array.from(new Set(all.map((j) => j.location.city))).sort(),
  };
}

async function jobDetail(c: ApiContext): Promise<CandidateJobDetail> {
  const { candidate, state } = await snapshotFor();
  const job = visibleJob(state, candidate, c.params.id);
  const application = state.applications.find((a) => a.jobId === job.id && a.candidateId === candidate.id);
  const invitation = state.candidateInvitations.find((i) => i.jobId === job.id && i.candidateId === candidate.id);
  const open = jobOpenForApplications(job);
  return {
    job: {
      id: job.id,
      title: job.title,
      shareUrl: publicApplicationUrl(job.slug),
      orgName: orgName(state, job.orgId),
      department: job.department,
      description: job.description,
      responsibilities: job.responsibilities,
      location: job.location.label,
      arrangementLabel: ARRANGEMENT_LABELS[job.arrangement],
      employmentTypeLabel: formatEmploymentTypes(job.employmentTypes),
      salaryLabel: job.salary ? formatSalaryRange(job.salary) : "Pay not listed",
      weeklyHoursLabel: job.weeklyHours ? `${job.weeklyHours.min}–${job.weeklyHours.max} hrs/wk` : "Hours not listed",
      startDate: job.startDate ?? null,
      deadline: job.deadline ?? null,
    },
    fit: toTwoWayFit(jobFit(candidate, job)),
    application: application ? { id: application.id, appliedAt: application.appliedAt, status: status(application.stage) } : null,
    invitation: invitation ? { id: invitation.id, status: invitation.status, message: invitation.message } : null,
    canApply: !application && open.open,
    closedReason: open.open ? null : open.reason,
    questions: [...job.questions].sort((a, b) => a.order - b.order),
    prefill: prefillAnswers(job, job.questions, candidate),
    savedResume: candidate.resume ? { fileName: candidate.resume.fileName, uploadedAt: candidate.resume.uploadedAt } : null,
  };
}

/** Save a résumé (PDF or DOCX, up to 5 MB) on the profile, from the app. It's attached to applications that ask for one. */
async function uploadResume(c: ApiContext): Promise<{ ok: true; savedResume: { fileName: string; uploadedAt: string } | null }> {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw new ApiError(400, "bad_request", "Choose a PDF or Word résumé to upload.");
  }
  const res = await uploadProfileResume(form);
  if (!res.ok) throw new ApiError(400, "validation_failed", res.error, { resume: res.error });
  const { candidate } = await snapshotFor();
  return { ok: true, savedResume: candidate.resume ? { fileName: candidate.resume.fileName, uploadedAt: candidate.resume.uploadedAt } : null };
}

const answerValue = z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string().max(200)).max(50), z.null(), z.record(z.string(), z.unknown())]);
const applySchema = z.object({ answers: z.record(z.string().max(100), answerValue) });

async function apply(c: ApiContext): Promise<ApplyResponse> {
  const { candidate, state } = await snapshotFor();
  const job = visibleJob(state, candidate, c.params.id);
  const { answers } = await parseBody(c.req, applySchema);
  const form = new FormData();
  form.set("jobId", job.id);
  form.set("answers", JSON.stringify(answers));
  const res = await applyWithProfile(form);
  if (!res.ok && res.fieldErrors) throw new ApiError(400, "validation_failed", res.error, res.fieldErrors);
  return unwrap(res)!;
}

// ---------------------------------------------------------------------------
// Applications, clarifications, invitations, interviews
// ---------------------------------------------------------------------------

async function listApplications(): Promise<{ items: CandidateApplication[] }> {
  const { candidate, state } = await snapshotFor();
  return { items: (await loadCandidateApplicationRows(candidate)).map((a) => toApplication(state, a)) };
}

async function withdraw(c: ApiContext): Promise<OkResponse> {
  unwrap(await withdrawApplication(c.params.id));
  return { ok: true, message: "Application withdrawn." };
}

const CLAR_STATUS_TEXT = { answered: "Answered", declined: "Not answered", expired: "Expired", cancelled: "Withdrawn by employer", pending: "Waiting for you" } as const;

function clarificationsFor(state: CandidateSnapshot, candidate: Candidate): ClarificationsResponse {
  const job = (id: string) => state.jobs.find((j) => j.id === id)?.title ?? "Role";
  const mine = state.clarifications.filter((c) => c.candidateId === candidate.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const now = Date.now();
  const toItem = (c: (typeof mine)[number]): ClarificationItem => ({
    id: c.id,
    orgName: orgName(state, c.orgId),
    jobTitle: job(c.jobId),
    question: c.question,
    reason: c.reason,
    answerType: c.answerType,
    options: c.options ?? null,
    status: c.status,
    statusLabel: CLAR_STATUS_TEXT[c.status],
    createdAt: c.createdAt,
    dueAt: c.dueAt,
    overdue: c.status === "pending" && Date.parse(c.dueAt) < now,
    answer: c.response ? (typeof c.response.value === "boolean" ? (c.response.value ? "Yes" : "No") : String(c.response.value)) : null,
  });
  return {
    pending: mine.filter((c) => c.status === "pending").map(toItem),
    history: mine
      .filter((c) => c.status !== "pending")
      .slice(0, 30)
      .map(toItem),
    weeklyLimit: candidate.notificationPrefs.maxClarificationsPerWeek,
  };
}

async function listClarifications(): Promise<ClarificationsResponse> {
  const { candidate, state } = await snapshotFor();
  return clarificationsFor(state, candidate);
}

const answerSchema = z.object({ value: z.union([z.string().max(1000), z.number(), z.boolean()]) });

/** Same path as the web: validate → save as clarification evidence → recalculate the match → notify the employer. */
async function answerClarification(c: ApiContext): Promise<OkResponse> {
  const { value } = await parseBody(c.req, answerSchema);
  unwrap(await answerMyClarification(c.params.id, value));
  return { ok: true, message: "Answer sent. The employer sees the updated information straight away." };
}

async function declineClarification(c: ApiContext): Promise<OkResponse> {
  unwrap(await declineMyClarification(c.params.id));
  return { ok: true, message: "The employer will review your application with the information they already have." };
}

function invitationsFor(state: CandidateSnapshot, candidate: Candidate): CandidateInvitationItem[] {
  return state.candidateInvitations
    .filter((i) => i.candidateId === candidate.id)
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    .map((i) => ({
      id: i.id,
      orgName: orgName(state, i.orgId),
      jobId: i.jobId,
      jobTitle: state.jobs.find((j) => j.id === i.jobId)?.title ?? "Role",
      message: i.message,
      status: i.status,
      sentAt: i.sentAt,
      respondedAt: i.respondedAt ?? null,
      candidateMessage: i.candidateMessage ?? null,
    }));
}

async function listInvitations(): Promise<{ items: CandidateInvitationItem[] }> {
  const { candidate, state } = await snapshotFor();
  return { items: invitationsFor(state, candidate) };
}

const invitationSchema = z.object({ response: z.enum(["declined", "info_requested"]), message: z.string().trim().max(1000).optional() });

async function respondInvitation(c: ApiContext): Promise<OkResponse> {
  const { response, message } = await parseBody(c.req, invitationSchema);
  unwrap(await respondToInvitation(c.params.id, response, message));
  return { ok: true, message: response === "declined" ? "Invitation declined." : "Your question was sent to the employer in the app." };
}

function interviewsFor(state: CandidateSnapshot, candidate: Candidate): CandidateInterviewItem[] {
  return state.interviews
    .filter((i) => i.candidateId === candidate.id)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((i) => ({
      ...interviewSummary(i),
      applicationId: i.applicationId,
      jobTitle: state.jobs.find((j) => j.id === i.jobId)?.title ?? "Role",
      orgName: orgName(state, i.orgId),
      canRespond: (i.status === "proposed" || i.status === "confirmed") && Date.parse(i.scheduledAt) > Date.now(),
    }));
}

async function listInterviews(): Promise<{ items: CandidateInterviewItem[]; calendarNote: string }> {
  const { candidate, state } = await snapshotFor();
  return { items: interviewsFor(state, candidate), calendarNote: CALENDAR_NOTE };
}

const CALENDAR_NOTE = "Calendar sync isn't connected. Interview times are tracked in Matchbase only.";

const interviewSchema = z.object({ response: z.enum(["confirmed", "reschedule_requested"]), message: z.string().trim().max(500).optional() });

async function respondInterview(c: ApiContext): Promise<OkResponse> {
  const { response, message } = await parseBody(c.req, interviewSchema);
  unwrap(await respondToInterview(c.params.id, response, message));
  return { ok: true, message: response === "confirmed" ? "Interview confirmed. The interviewers were notified in the app." : "Reschedule request sent to the interviewers in the app." };
}

async function inbox(): Promise<CandidateInbox> {
  const { candidate, state } = await snapshotFor();
  return { clarifications: clarificationsFor(state, candidate), invitations: invitationsFor(state, candidate), interviews: interviewsFor(state, candidate), calendarNote: CALENDAR_NOTE };
}

// ---------------------------------------------------------------------------
// Availability & profile
// ---------------------------------------------------------------------------

function activeApplicationOptions(state: CandidateSnapshot, candidate: Candidate) {
  return state.applications
    .filter((a) => a.candidateId === candidate.id && a.stage !== "closed" && a.stage !== "hired")
    .map((a) => {
      const job = state.jobs.find((j) => j.id === a.jobId);
      return { id: a.id, label: `${job?.title ?? "Role"} · ${orgName(state, a.orgId)}` };
    });
}

async function getAvailability(): Promise<AvailabilityResponse> {
  const { candidate, state } = await snapshotFor();
  return {
    availability: candidate.availability,
    updatedAt: candidate.availabilityUpdatedAt,
    summary: summariseAvailability(candidate.availability),
    totalHours: totalAvailableHours(candidate.availability),
    activeApplications: activeApplicationOptions(state, candidate),
  };
}

const block = z.object({ start: z.number().int().min(0).max(1439), end: z.number().int().min(1).max(1440).nullable() });
const day = z.object({ status: z.enum(["available", "unavailable", "unknown"]), blocks: z.array(block).max(6) });
const availabilitySchema = z.object({
  availability: z.object({
    timezone: z.string().min(1).max(64),
    days: z.object({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day }),
    maxWeeklyHours: z.number().min(0).max(80).optional(),
    minWeeklyHours: z.number().min(0).max(80).optional(),
  }),
  shareWithApplicationIds: z.array(z.string().max(64)).max(50).default([]),
});

async function putAvailability(c: ApiContext): Promise<UpdateAvailabilityResponse> {
  const body = await parseBody(c.req, availabilitySchema);
  return unwrap(await updateAvailability(body.availability, body.shareWithApplicationIds))!;
}

function toProfile(c: Candidate, isDemo: boolean): CandidateProfile {
  return {
    resume: c.resume ? { fileName: c.resume.fileName, uploadedAt: c.resume.uploadedAt } : null,
    fullName: c.fullName,
    preferredName: c.preferredName,
    email: c.email,
    phone: c.phone ?? null,
    headline: c.headline,
    summary: c.summary,
    locationLabel: c.location.label,
    searchStatus: c.searchStatus,
    searchStatusLabel: SEARCH_STATUS_LABELS[c.searchStatus],
    skills: c.skills,
    languages: c.languages ?? [],
    yearsExperience: c.yearsExperience,
    workRights: c.workRights ?? null,
    qualifications: c.qualifications.map((q) => ({ name: q.name, expiresAt: q.expiresAt ?? null, sourceLabel: q.source === "self_reported" ? "Self-reported" : "Verified" })),
    experience: c.experience.map((e) => ({ title: e.title, employer: e.employer, startDate: e.startDate, endDate: e.endDate ?? null })),
    profileUpdatedAt: c.profileUpdatedAt,
    isDemo,
  };
}

async function getProfile(): Promise<CandidateProfile> {
  const { candidate, user } = await requireCandidate();
  return toProfile(candidate, user.isDemo);
}

const profilePatch = z.object({
  fullName: z.string().optional(),
  preferredName: z.string().optional(),
  phone: z.string().optional(),
  headline: z.string().optional(),
  summary: z.string().optional(),
  searchStatus: z.enum(["actively_looking", "open_to_opportunities", "not_looking", "temporarily_unavailable"]).optional(),
  skills: z.array(z.string()).max(40).optional(),
  languages: z.array(z.object({ name: z.string().max(40), level: z.enum(["basic", "conversational", "fluent", "native"]) })).max(10).optional(),
  workRights: z.boolean().nullable().optional(),
});

/**
 * Saves the basics the app edits through the same field-level actions as the
 * web profile page. Contact, location and work-rights changes stay on the web,
 * where the full form validates postcode and region together.
 */
async function patchProfile(c: ApiContext): Promise<CandidateProfile> {
  const patch = await parseBody(c.req, profilePatch);
  const webOnly = (["preferredName", "phone", "searchStatus", "workRights"] as const).filter((k) => patch[k] !== undefined);
  if (webOnly.length) throw new ApiError(400, "validation_failed", "Change your contact details, search status and work rights on the Matchbase website.");
  for (const field of ["fullName", "headline", "summary"] as const) {
    const value = patch[field];
    if (value !== undefined) unwrap(await updateProfileField(field, value));
  }
  if (patch.skills) unwrap(await updateProfileSkills(patch.skills));
  if (patch.languages) unwrap(await updateProfileLanguages(patch.languages));
  return getProfile();
}

// ---------------------------------------------------------------------------
// Privacy & consent
// ---------------------------------------------------------------------------

const CONSENT_LABELS: Record<ConsentType, string> = {
  marketplace_discovery: "Marketplace discovery",
  application_processing: "Application processing",
  marketing_email: "Product emails",
  clarification_messages: "Follow-up questions",
};

const PURPOSE_LABELS = { marketplace_profile_view: "Viewed your marketplace preview", application_review: "Reviewed your application", export: "Exported application data" } as const;

const MODE_EXPLANATION: Record<MarketplaceMode, string> = {
  visible: "Employers on Matchbase can see an anonymised preview (no name, contact details or exact location) and invite you to apply.",
  paused: "Your preview is hidden for now. Turn visibility back on whenever you like.",
  hidden: "Off. Employers can only see you when you apply to them.",
};

async function getPrivacy(): Promise<PrivacyResponse> {
  const { candidate: c, user, state } = await snapshotFor();
  const latest = (t: ConsentType) => [...c.consents].reverse().find((x) => x.type === t);
  const mode = marketplaceMode(c);
  return {
    marketplace: { mode, explanation: MODE_EXPLANATION[mode] },
    consents: {
      clarificationMessages: latest("clarification_messages")?.granted ?? c.notificationPrefs.clarificationRequests,
      marketingEmail: latest("marketing_email")?.granted ?? false,
    },
    history: [...c.consents].reverse().map((e) => ({ id: e.id, type: e.type, typeLabel: CONSENT_LABELS[e.type], granted: e.granted, at: e.at, context: e.context })),
    accessLog: state.dataAccessLogs
      .filter((l) => l.candidateId === c.id)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 25)
      .map((l) => ({ id: l.id, orgName: orgName(state, l.orgId), purposeLabel: PURPOSE_LABELS[l.purpose], at: l.at })),
    pendingDeletion: state.deletionRequests.some((r) => r.userId === user.id && r.status === "pending"),
  };
}

const marketplaceSchema = z.object({ mode: z.enum(["visible", "paused", "hidden"]) });

async function putMarketplace(c: ApiContext): Promise<PrivacyResponse> {
  const { mode } = await parseBody(c.req, marketplaceSchema);
  unwrap(await setMarketplaceSettings({ discoverable: mode !== "hidden", paused: mode === "paused" }));
  return getPrivacy();
}

const consentSchema = z.object({ type: z.enum(["clarification_messages", "marketing_email"]), granted: z.boolean() });

async function postConsent(c: ApiContext): Promise<PrivacyResponse> {
  const { type, granted } = await parseBody(c.req, consentSchema);
  unwrap(await setConsent(type, granted));
  return getPrivacy();
}

async function postDeletionRequest(): Promise<OkResponse> {
  unwrap(await requestAccountDeletion());
  return { ok: true, message: "Deletion requested. Marketplace discovery stopped immediately; the deletion itself is processed manually." };
}

/** Every candidate endpoint first requires a candidate profile, so employer-only accounts get 403 before any input is read. */
export const candidateRoutes = [
  route("GET", "/candidate/dashboard", dashboard),
  route("GET", "/candidate/jobs", listJobs),
  route("GET", "/candidate/jobs/:id", jobDetail),
  route("POST", "/candidate/jobs/:id/apply", apply),
  route("POST", "/candidate/profile/resume", uploadResume),
  route("GET", "/candidate/applications", listApplications),
  route("POST", "/candidate/applications/:id/withdraw", withdraw),
  route("GET", "/candidate/inbox", inbox),
  route("GET", "/candidate/clarifications", listClarifications),
  route("POST", "/candidate/clarifications/:id/answer", answerClarification),
  route("POST", "/candidate/clarifications/:id/decline", declineClarification),
  route("GET", "/candidate/invitations", listInvitations),
  route("POST", "/candidate/invitations/:id/respond", respondInvitation),
  route("GET", "/candidate/interviews", listInterviews),
  route("POST", "/candidate/interviews/:id/respond", respondInterview),
  route("GET", "/candidate/availability", getAvailability),
  route("PUT", "/candidate/availability", putAvailability),
  route("GET", "/candidate/profile", getProfile),
  route("PATCH", "/candidate/profile", patchProfile),
  route("GET", "/candidate/privacy", getPrivacy),
  route("PUT", "/candidate/privacy/marketplace", putMarketplace),
  route("POST", "/candidate/privacy/consents", postConsent),
  route("POST", "/candidate/privacy/deletion-request", postDeletionRequest),
].map((r) => ({
  ...r,
  handler: async (c: ApiContext) => {
    await requireCandidate();
    return r.handler(c);
  },
}));
