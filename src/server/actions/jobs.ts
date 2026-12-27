"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkLimit } from "@/lib/billing/plans";
import { checkCriterionText } from "@/lib/fairness/guard";
import { buildDefaultQuestions } from "@/lib/forms/questions";
import { salaryFromDetails } from "@/lib/jobs/details";
import { jobDetailsSchema, jobDraftSchema, publishProblems, validateRequirements, type JobDetailsInput, type RequirementIssue } from "@/lib/jobs/schema";
import type { ApplicationQuestion, Job, JobStatus, Requirement } from "@/lib/domain/types";
import { describeLocations, locationAllowed } from "@/lib/access/member-access";
import { canActAsVerifiedOrganisation, PUBLISH_BLOCKED_MESSAGE } from "@/lib/abn/legitimacy";
import { jobRiskBlockedMessage, screenJobContent } from "@/lib/jobs/risk-screen";
import { requireEmployer, type EmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { dataMode, getHiringRepo } from "@/server/db";
import { getOrgJob, listJobApplications, matchesFor } from "@/server/queries/hiring-data";
import { recordAuditEvent } from "@/server/services/notifications";
import { getJobMatches, invalidateJob, outcomeCounts } from "@/server/services/matching";
import { publicApplicationUrl } from "@/lib/jobs/public-link";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import QRCode from "qrcode";

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 48);
}

function assertLocationAllowed(ctx: EmployerContext, city: string) {
  if (!locationAllowed(ctx.access.locations, city)) throw new UserFacingError(`You can only manage jobs in ${describeLocations(ctx.access.locations)}. Ask a team manager to change your locations.`);
}

function assertCanPublishPublicly(ctx: EmployerContext) {
  if (ctx.org.suspendedAt) throw new UserFacingError("This employer account is suspended. Publishing is unavailable.");
  if (!canActAsVerifiedOrganisation(ctx.org)) throw new UserFacingError(PUBLISH_BLOCKED_MESSAGE);
}

function assertJobPassesRiskScreen(job: { title?: string; description?: string; location?: { label?: string } }) {
  const risk = screenJobContent({
    title: job.title,
    description: job.description,
    locationLabel: job.location?.label,
  });
  if (risk.outcome === "block" || risk.outcome === "hold") {
    throw new UserFacingError(jobRiskBlockedMessage(risk));
  }
}

function toJobFields(v: z.output<typeof jobDetailsSchema>) {
  if (v.salaryMin !== undefined && v.salaryMax !== undefined && v.salaryMax < v.salaryMin) throw new UserFacingError("Maximum pay must be at least the minimum.");
  if (v.includeHours && v.hoursMin !== undefined && v.hoursMax !== undefined && v.hoursMax < v.hoursMin) {
    throw new UserFacingError("Maximum weekly hours must be at least the minimum.");
  }
  return {
    title: v.title,
    department: v.department,
    industry: v.industry,
    employmentTypes: v.employmentTypes,
    positions: v.positions ?? 1,
    description: v.description,
    responsibilities: v.responsibilities,
    location: { lat: v.lat, lng: v.lng, label: v.locationLabel, city: v.city, country: v.country },
    arrangement: v.arrangement,
    salary: salaryFromDetails(v),
    weeklyHours: v.includeHours && v.hoursMin !== undefined && v.hoursMax !== undefined ? { min: v.hoursMin, max: v.hoursMax } : undefined,
    contractDuration: v.contractDuration || undefined,
    startDate: v.startDate,
    deadline: v.deadline,
    reference: v.reference || undefined,
  } satisfies Partial<Job>;
}

const isLive = () => dataMode() === "supabase";

/** Saves a job loaded with getOrgJob. Demo jobs are mutated in place, so only the store needs committing. */
async function saveJob(job: Job): Promise<Job> {
  if (!isLive()) {
    commit([job.id]);
    return job;
  }
  return getHiringRepo().upsertJob(job);
}

async function openJobCount(ctx: EmployerContext): Promise<number> {
  if (!isLive()) return db().jobs.filter((j) => j.orgId === ctx.org.id && j.status === "open").length;
  return (await getHiringRepo().listJobs(ctx.org.id, { status: "open" })).length;
}

async function outcomeCountsFor(ctx: EmployerContext, job: Job, trigger?: "requirements_changed") {
  if (!isLive()) return outcomeCounts(getJobMatches(job, trigger).values());
  return outcomeCounts(matchesFor(job, await listJobApplications(ctx, job.id)).values());
}

export type RequirementsResult = ActionResult<{ version: number; counts: ReturnType<typeof outcomeCounts>; previous: ReturnType<typeof outcomeCounts> }> & { issues?: RequirementIssue[] };

/**
 * Replaces a job's requirements. Bumps the requirements version so every
 * application is re-evaluated, and records the change in the audit log.
 */
export async function updateRequirements(jobId: string, requirements: Requirement[]): Promise<RequirementsResult> {
  const validated = validateRequirements(requirements);
  if (!validated.ok) return { ok: false, error: "Please fix the highlighted requirements.", issues: validated.issues };
  return run(async () => {
    const ctx = await requireEmployer("jobs:edit");
    const job = await getOrgJob(ctx, jobId);
    const previous = await outcomeCountsFor(ctx, job);
    job.requirements = validated.value.map((r, i) => ({ ...r, order: i, weight: r.kind === "essential" ? 0 : r.weight }));
    job.requirementsVersion++;
    job.updatedAt = new Date().toISOString();
    // Add form questions for any newly referenced attributes, keeping employer edits to existing ones.
    const existingAttrs = new Set(job.questions.map((q) => q.attribute).filter(Boolean));
    const additions = buildDefaultQuestions(job).filter((q) => q.attribute && !existingAttrs.has(q.attribute));
    if (additions.length) job.questions = [...job.questions, ...additions].map((q, i) => ({ ...q, order: i }));
    invalidateJob(job.id);
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "job.requirements_updated",
      targetType: "job",
      targetId: job.id,
      detail: `Version ${job.requirementsVersion}: ${job.requirements.length} requirements`,
    });
    const saved = await saveJob(job);
    job.requirementsVersion = saved.requirementsVersion;
    const counts = await outcomeCountsFor(ctx, job, "requirements_changed");
    revalidatePath(`/employer/jobs/${job.id}`, "layout");
    return { version: job.requirementsVersion, counts, previous };
  });
}

/**
 * Saves the new-job wizard. Drafts may be half-finished; publishing needs the full details.
 * With `draftId`, the existing draft is updated (and published, if asked) instead of creating another job.
 */
const questionSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().trim().min(2).max(200),
  help: z.string().trim().max(300).optional(),
  type: z.enum(["short_text", "long_text", "single_choice", "multi_choice", "yes_no", "number", "date", "time_range", "availability_grid", "file"]),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  attribute: z.string().optional(),
  showIf: z.object({ questionId: z.string(), equals: z.union([z.string(), z.boolean()]) }).optional(),
  day: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]).optional(),
  order: z.number().int().min(0),
});

function checkedQuestions(questions: ApplicationQuestion[]): ApplicationQuestion[] {
  const parsed = z.array(questionSchema).max(40).safeParse(questions);
  if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check the application questions.");
  for (const q of parsed.data) {
    const issues = [q.label, q.help ?? "", ...(q.options ?? [])].flatMap(checkCriterionText);
    if (issues.length) throw new UserFacingError(`“${q.label}”: ${issues[0].message}`);
    if (q.showIf && !parsed.data.some((o) => o.id === q.showIf!.questionId)) throw new UserFacingError(`“${q.label}” depends on a question that no longer exists.`);
  }
  return parsed.data.map((q, i) => ({ ...q, order: i })) as ApplicationQuestion[];
}

export async function createJob(
  details: JobDetailsInput,
  requirements: Requirement[],
  publish: boolean,
  draftId?: string,
  questions?: ApplicationQuestion[],
): Promise<ActionResult<{ jobId: string; slug: string }> & { issues?: RequirementIssue[] }> {
  const validated = validateRequirements(requirements);
  if (!validated.ok) return { ok: false, error: "Please fix the highlighted requirements.", issues: validated.issues };
  return run(async () => {
    const ctx = await requireEmployer(draftId ? "jobs:edit" : "jobs:create");
    const parsed = (publish ? jobDetailsSchema : jobDraftSchema).safeParse(details);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check the job details.");
    for (const issue of [parsed.data.title, parsed.data.description].flatMap(checkCriterionText)) throw new UserFacingError(`Job details: ${issue.message}`);
    assertLocationAllowed(ctx, parsed.data.city);
    if (publish) {
      if (!ctx.can("jobs:publish")) throw new UserFacingError("You don't have permission to publish jobs.");
      assertCanPublishPublicly(ctx);
      assertJobPassesRiskScreen(parsed.data);
      const limit = checkLimit(ctx.plan, "activeJobs", await openJobCount(ctx));
      if (!limit.allowed) throw new UserFacingError(`${limit.reason} Save as a draft or upgrade your plan.`);
    }
    const now = new Date().toISOString();
    const base = toJobFields(parsed.data);

    if (draftId) {
      const job = await getOrgJob(ctx, draftId);
      if (job.status !== "draft") throw new UserFacingError("This job has already been published. Edit it from its Details and Requirements tabs.");
      const existingAttrs = new Set(job.questions.map((q) => q.attribute).filter(Boolean));
      Object.assign(job, base, {
        slug: `${slugify(base.title)}-${job.id.slice(-6)}`,
        requirements: validated.value.map((r, i) => ({ ...r, order: i })),
        requirementsVersion: job.requirementsVersion + 1,
        status: publish ? "open" : "draft",
        marketplaceVisible: publish,
        updatedAt: now,
        publishedAt: publish ? now : undefined,
      } satisfies Partial<Job>);
      if (questions) job.questions = checkedQuestions(questions);
      else {
        const additions = buildDefaultQuestions(job).filter((q) => q.attribute && !existingAttrs.has(q.attribute));
        if (additions.length) job.questions = [...job.questions, ...additions].map((q, i) => ({ ...q, order: i }));
      }
      invalidateJob(job.id);
      await saveJob(job);
      await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: publish ? "job.published" : "job.updated", targetType: "job", targetId: job.id, detail: job.title });
      revalidatePath("/employer", "layout");
      if (publish) revalidatePath("/candidate/jobs");
      return { jobId: job.id, slug: job.slug };
    }

    const id = newId("job");
    const createdByHiringManager = ctx.access.assignedJobsOnly;
    const job: Job = {
      id,
      orgId: ctx.org.id,
      slug: `${slugify(base.title)}-${id.slice(-6)}`,
      ...base,
      status: publish ? "open" : "draft",
      requirements: validated.value.map((r, i) => ({ ...r, order: i })),
      requirementsVersion: 1,
      questions: [],
      marketplaceVisible: publish,
      createdAt: now,
      updatedAt: now,
      publishedAt: publish ? now : undefined,
      hiringManagerId: createdByHiringManager ? ctx.user.id : undefined,
    };
    job.questions = questions ? checkedQuestions(questions) : buildDefaultQuestions(job);
    if (isLive()) {
      // A database trigger assigns the job to a hiring manager who creates it.
      await getHiringRepo().upsertJob(job);
      await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: publish ? "job.published" : "job.created", targetType: "job", targetId: id, detail: job.title });
      revalidatePath("/employer", "layout");
      if (publish) revalidatePath("/candidate/jobs");
      return { jobId: id, slug: job.slug };
    }
    const state = db();
    state.jobs.push(job);
    // Assigned-jobs-only members would otherwise lose access to the job they just created.
    if (createdByHiringManager) {
      const member = state.members.find((m) => m.id === ctx.member.id);
      if (member && !member.assignedJobIds.includes(id)) member.assignedJobIds = [...member.assignedJobIds, id];
    }
    await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: publish ? "job.published" : "job.created", targetType: "job", targetId: id, detail: job.title });
    commit([id]);
    revalidatePath("/employer", "layout");
    if (publish) revalidatePath("/candidate/jobs");
    return { jobId: id, slug: job.slug };
  });
}

export async function updateJobDetails(jobId: string, details: JobDetailsInput): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("jobs:edit");
    const job = await getOrgJob(ctx, jobId);
    const parsed = (job.status === "draft" ? jobDraftSchema : jobDetailsSchema).safeParse(details);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check the job details.");
    for (const issue of [parsed.data.title, parsed.data.description].flatMap(checkCriterionText)) throw new UserFacingError(`Job details: ${issue.message}`);
    assertLocationAllowed(ctx, parsed.data.city);
    Object.assign(job, toJobFields(parsed.data), { updatedAt: new Date().toISOString() });
    if (job.status === "draft") job.slug = `${slugify(job.title)}-${job.id.slice(-6)}`;
    await saveJob(job);
    await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: "job.updated", targetType: "job", targetId: job.id });
    revalidatePath(`/employer/jobs/${job.id}`, "layout");
    revalidatePath("/candidate/jobs");
    revalidatePath(`/apply/${job.slug}`);
    return undefined;
  });
}

export async function setJobStatus(jobId: string, status: JobStatus): Promise<ActionResult> {
  return run(async () => {
    const s = z.enum(["draft", "open", "paused", "closed"]).parse(status);
    const ctx = await requireEmployer(s === "open" ? "jobs:publish" : "jobs:edit");
    const job = await getOrgJob(ctx, jobId);
    if (s === "open" && job.status !== "open") {
      const missing = publishProblems(job);
      if (missing.length) throw new UserFacingError(`Finish the job before publishing: ${missing.join(" ")}`);
      assertCanPublishPublicly(ctx);
      assertJobPassesRiskScreen(job);
      const limit = checkLimit(ctx.plan, "activeJobs", await openJobCount(ctx));
      if (!limit.allowed) throw new UserFacingError(`${limit.reason} Close another job or upgrade your plan.`);
      job.publishedAt ??= new Date().toISOString();
      job.marketplaceVisible = true;
      if (!job.slug) job.slug = `${slugify(job.title || "job")}-${job.id.slice(-6)}`;
    }
    job.status = s;
    job.updatedAt = new Date().toISOString();
    await saveJob(job);
    await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: `job.${s}`, targetType: "job", targetId: job.id });
    revalidatePath("/employer", "layout");
    revalidatePath("/candidate/jobs");
    revalidatePath(`/apply/${job.slug}`);
    return undefined;
  });
}

/** QR for the public application link. The URL itself is created when the job is published. */
export async function applicationLinkQr(jobId: string): Promise<ActionResult<{ dataUrl: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const job = await getOrgJob(ctx, jobId);
    if (job.status === "draft" || !job.slug) throw new UserFacingError("Publish the job before sharing its application link.");
    const dataUrl = await QRCode.toDataURL(publicApplicationUrl(job.slug), {
      margin: 1,
      width: 280,
      color: { dark: "#14213D", light: "#FFFFFF" },
    });
    return { dataUrl };
  });
}

/**
 * Permanently deletes a job and its hiring data (applications, interviews,
 * clarifications, scenarios, invitations tied to it). Closing is softer —
 * use this only when the employer confirms they want it gone.
 */
export async function deleteJob(jobId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("jobs:edit");
    const job = await getOrgJob(ctx, jobId);
    if (isLive()) {
      // Applications, clarifications, interviews and invitations cascade in the database.
      const deleted = await getHiringRepo().deleteJob(ctx.org.id, job.id);
      if (!deleted) throw new UserFacingError("This job could not be deleted. It may already be gone.");
      invalidateJob(job.id);
      await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: "job.deleted", targetType: "job", targetId: job.id, detail: job.title });
      revalidatePath("/employer", "layout");
      revalidatePath("/candidate/jobs");
      revalidatePath(`/apply/${job.slug}`);
      return undefined;
    }
    const state = db();
    const appIds = new Set(state.applications.filter((a) => a.jobId === job.id).map((a) => a.id));

    state.jobs = state.jobs.filter((j) => j.id !== job.id);
    state.applications = state.applications.filter((a) => a.jobId !== job.id);
    state.clarifications = state.clarifications.filter((c) => c.jobId !== job.id);
    state.interviews = state.interviews.filter((i) => i.jobId !== job.id);
    state.candidateInvitations = state.candidateInvitations.filter((i) => i.jobId !== job.id);
    state.hiringScenarios = state.hiringScenarios.filter((s) => s.jobId !== job.id);
    state.matchingRuns = state.matchingRuns.filter((r) => r.jobId !== job.id);
    state.importJobs = state.importJobs.filter((i) => i.jobId !== job.id);
    state.shortlists = state.shortlists.flatMap((s) => {
      const applicationIds = s.applicationIds.filter((id) => !appIds.has(id));
      if (s.jobId === job.id) return applicationIds.length ? [{ ...s, jobId: undefined, applicationIds }] : [];
      return [{ ...s, applicationIds }];
    });

    for (const m of state.members) {
      if (m.orgId === ctx.org.id && m.assignedJobIds.includes(job.id)) {
        m.assignedJobIds = m.assignedJobIds.filter((id) => id !== job.id);
      }
    }
    if (state.autoApplyQueue) state.autoApplyQueue = state.autoApplyQueue.filter((q) => q.jobId !== job.id);
    if (state.employmentInvitations) {
      state.employmentInvitations = state.employmentInvitations.map((inv) => (inv.jobId === job.id ? { ...inv, jobId: undefined } : inv));
    }
    if (state.recruitmentRequests) {
      state.recruitmentRequests = state.recruitmentRequests.map((r) => (r.jobId === job.id ? { ...r, jobId: undefined } : r));
    }
    if (state.offers) {
      const offerIds = new Set(state.offers.filter((o) => o.jobId === job.id || appIds.has(o.applicationId)).map((o) => o.id));
      state.offers = state.offers.filter((o) => !offerIds.has(o.id));
      if (state.contracts) state.contracts = state.contracts.filter((c) => !offerIds.has(c.offerId));
    }

    invalidateJob(job.id);
    await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: "job.deleted", targetType: "job", targetId: job.id, detail: job.title });
    commit();
    revalidatePath("/employer", "layout");
    revalidatePath("/candidate/jobs");
    revalidatePath(`/apply/${job.slug}`);
    return undefined;
  });
}

export async function setMarketplaceVisibility(jobId: string, visible: boolean): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("jobs:publish");
    const job = await getOrgJob(ctx, jobId);
    if (visible) {
      assertCanPublishPublicly(ctx);
      if (job.status !== "open") throw new UserFacingError("Only a published job can be shown publicly. Publish it after the business is verified.");
    }
    job.marketplaceVisible = visible;
    await saveJob(job);
    revalidatePath(`/employer/jobs/${job.id}`, "layout");
    return undefined;
  });
}

export async function updateQuestions(jobId: string, questions: ApplicationQuestion[]): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("jobs:edit");
    const job = await getOrgJob(ctx, jobId);
    job.questions = checkedQuestions(questions);
    job.updatedAt = new Date().toISOString();
    await saveJob(job);
    await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: "job.form_updated", targetType: "job", targetId: job.id });
    revalidatePath(`/employer/jobs/${job.id}`, "layout");
    return undefined;
  });
}
