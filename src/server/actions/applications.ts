"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Application, Job, MissingInfo, PipelineStage } from "@/lib/domain/types";
import { missingKey } from "@/lib/matching/evaluate";
import { assertJobAccess, requireEmployer, type EmployerContext } from "@/server/auth/session";
import { dataMode, getHiringRepo, getWorkforceRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { moveStage, requestClarifications } from "@/server/services/clarifications";
import { matchApplication } from "@/server/services/matching";
import { placeApplicantInPeople } from "@/server/services/place-in-people";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { mapLimit } from "@/server/db/paging";
import { parseApplicationFilters, queryApplications } from "@/server/queries/applications";
import { loadApplicationsSource } from "@/server/queries/hiring-data";

const STAGES = ["applied", "screening", "clarification", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"] as const;

/** Applications updated at once by bulk actions. */
const BULK_CONCURRENCY = 5;

async function loadApp(ctx: EmployerContext, applicationId: string): Promise<{ app: Application; job: Job }> {
  const repo = getHiringRepo();
  const app = await repo.getApplication(ctx.org.id, applicationId);
  if (!app) throw new UserFacingError("Application not found.");
  const job = assertJobAccess(ctx, (await repo.getJob(ctx.org.id, app.jobId)) ?? undefined);
  return { app, job };
}

function markReviewed(app: { firstReviewedAt?: string }) {
  app.firstReviewedAt ??= new Date().toISOString();
}

/** Most applicants one "select all matching" can pick up. */
const MAX_MATCHING_IDS = 20_000;

/**
 * Every application matching the applicant list's current filters, so a bulk
 * action can reach all of them rather than only the 50 on screen. `search` is
 * the list's address query string; `jobId` is set on a job's own list.
 */
export async function listMatchingApplicationIds(search: string, jobId?: string): Promise<ActionResult<{ ids: string[]; total: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("applications:move");
    const sp = Object.fromEntries(new URLSearchParams(search.slice(0, 4000)).entries());
    const f = parseApplicationFilters(sp, jobId || undefined);
    const source = dataMode() === "demo" ? undefined : await loadApplicationsSource(ctx, f.jobId);
    const { allRows, total } = queryApplications(ctx, { ...f, page: 1, pageSize: 1_000_000 }, source);
    return { ids: allRows.slice(0, MAX_MATCHING_IDS).map((r) => r.id), total };
  });
}

export async function moveApplicationStage(applicationIds: string[], stage: PipelineStage, note?: string): Promise<ActionResult<{ moved: number }>> {
  return run(async () => {
    const target = z.enum(STAGES).parse(stage);
    const ctx = await requireEmployer("applications:move");
    const sensitive = ctx.org.settings.pipelineStages.find((s) => s.id === target)?.sensitive ?? false;
    if (sensitive && !ctx.can("applications:move_sensitive")) throw new UserFacingError("Moving candidates to this stage requires recruiter permissions.");
    if (applicationIds.length === 0 || applicationIds.length > 500) throw new UserFacingError("Select between 1 and 500 applications.");
    const repo = getHiringRepo();
    const jobIds = new Set<string>();
    let moved = 0;
    // A few at a time: one by one, 50+ applicants took long enough to risk the
    // request timing out partway through.
    await mapLimit([...new Set(applicationIds)], BULK_CONCURRENCY, async (id) => {
      const { app, job } = await loadApp(ctx, id);
      if (app.stage === target) return;
      moveStage(app, target, ctx.user.id, note?.slice(0, 500));
      markReviewed(app);
      await repo.upsertApplication(app);
      jobIds.add(job.id);
      moved++;
      if (target === "hired") {
        const candidate = await repo.getCandidate(app.candidateId);
        if (candidate) {
          const offers = await getWorkforceRepo().listOffers(ctx.org.id, { applicationId: app.id });
          const accepted = offers.find((o) => o.status === "accepted") ?? null;
          const workplaceIds = accepted?.workplaceIds?.length
            ? accepted.workplaceIds
            : ctx.org.workplaces?.[0]
              ? [ctx.org.workplaces[0].id]
              : [];
          await placeApplicantInPeople({
            orgId: ctx.org.id,
            actorId: ctx.user.id,
            applicationId: app.id,
            candidate,
            roleTitle: job.title,
            employmentTypes: job.employmentTypes,
            startDate: (job.startDate ?? new Date().toISOString()).slice(0, 10),
            workplaceIds,
            offer: accepted,
            applicationAvailability: app.facts?.availability?.value.kind === "availability" ? app.facts.availability.value.value : undefined,
          });
        }
      }
    });
    if (dataMode() === "demo") {
      audit({
        orgId: ctx.org.id,
        actorId: ctx.user.id,
        action: "application.stage_changed",
        targetType: "application",
        targetId: applicationIds.length === 1 ? applicationIds[0] : `${applicationIds.length} applications`,
        detail: `→ ${target}${note ? ` (${note.slice(0, 120)})` : ""}`,
      });
      commit([...jobIds]);
    }
    revalidatePath("/employer", "layout");
    return { moved };
  });
}

export async function addNote(applicationId: string, body: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("notes:write");
    const text = z.string().trim().min(1, "Write a note first.").max(2000).parse(body);
    const { app } = await loadApp(ctx, applicationId);
    app.notes.unshift({ id: newId("note"), authorId: ctx.user.id, body: text, at: new Date().toISOString() });
    markReviewed(app);
    await getHiringRepo().upsertApplication(app);
    if (dataMode() === "demo") commit();
    revalidatePath(`/employer/candidates/${applicationId}`);
    return undefined;
  });
}

export async function overrideMatch(applicationId: string, decision: "advance" | "hold" | "not_progressing", reason: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("applications:override");
    const d = z.enum(["advance", "hold", "not_progressing"]).parse(decision);
    const why = z.string().trim().min(10, "Please give a reason of at least 10 characters.").max(1000).parse(reason);
    const { app, job } = await loadApp(ctx, applicationId);
    app.override = { decision: d, reason: why, by: ctx.user.id, at: new Date().toISOString() };
    markReviewed(app);
    if (d === "advance" && ["applied", "screening", "clarification"].includes(app.stage)) moveStage(app, "ready_for_review", ctx.user.id, `Override: ${why}`);
    if (d === "not_progressing" && ctx.can("applications:move_sensitive")) moveStage(app, "closed", ctx.user.id, `Override: ${why}`);
    await getHiringRepo().upsertApplication(app);
    if (dataMode() === "demo") {
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "application.override", targetType: "application", targetId: app.id, detail: `${d}: ${why}` });
      commit([job.id]);
    }
    revalidatePath(`/employer/candidates/${applicationId}`);
    return undefined;
  });
}

/** Sends targeted clarification questions for selected missing items (identified by missingKey). */
export async function sendClarifications(applicationId: string, keys: string[]): Promise<ActionResult<{ sent: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("clarifications:send");
    const { app, job } = await loadApp(ctx, applicationId);
    const result = matchApplication(job, app);
    const wanted = new Set(keys);
    const items: MissingInfo[] = result.missing.filter((m) => wanted.has(missingKey(m)));
    if (items.length === 0) throw new UserFacingError("Choose at least one question to send.");
    markReviewed(app);
    await getHiringRepo().upsertApplication(app);
    const created = await requestClarifications({ job, app, items, createdBy: ctx.user.id, dueDays: ctx.org.settings.clarificationResponseDays });
    revalidatePath("/employer", "layout");
    return { sent: created.length };
  });
}

/** Bulk: ask every selected applicant for their outstanding missing information. */
export async function bulkRequestMissingInfo(applicationIds: string[]): Promise<ActionResult<{ sent: number; skipped: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("clarifications:send");
    if (applicationIds.length > 200) throw new UserFacingError("Send clarifications to at most 200 applicants at a time.");
    let sent = 0;
    let skipped = 0;
    for (const id of applicationIds) {
      const { app, job } = await loadApp(ctx, id);
      const r = matchApplication(job, app);
      if (!r.missing.length) {
        skipped++;
        continue;
      }
      try {
        sent += (
          await requestClarifications({ job, app, items: r.missing, createdBy: ctx.user.id, dueDays: ctx.org.settings.clarificationResponseDays })
        ).length;
      } catch {
        skipped++;
      }
    }
    revalidatePath("/employer", "layout");
    return { sent, skipped };
  });
}

export async function cancelClarification(clarificationId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("clarifications:send");
    const repo = getHiringRepo();
    const clar = await repo.getClarification(ctx.org.id, clarificationId);
    if (!clar || clar.status !== "pending") throw new UserFacingError("This clarification is no longer pending.");
    await loadApp(ctx, clar.applicationId);
    clar.status = "cancelled";
    await repo.upsertClarification(clar);
    if (dataMode() === "demo") commit([clar.jobId]);
    revalidatePath(`/employer/candidates/${clar.applicationId}`);
    return undefined;
  });
}

export async function addToShortlist(applicationIds: string[], shortlistId: string | null, newName?: string): Promise<ActionResult<{ shortlistId: string }>> {
  return run(async () => {
    if (dataMode() !== "demo") {
      throw new UserFacingError("Shortlists are not yet available in production data mode.");
    }
    const ctx = await requireEmployer("applications:move");
    const state = db();
    let list = shortlistId ? state.shortlists.find((s) => s.id === shortlistId && s.orgId === ctx.org.id) : undefined;
    if (shortlistId && !list) throw new UserFacingError("Shortlist not found.");
    const jobIds = new Set<string>();
    for (const id of applicationIds) {
      const { job } = await loadApp(ctx, id);
      jobIds.add(job.id);
    }
    if (!list) {
      const name = z
        .string()
        .trim()
        .min(2, "Name the shortlist.")
        .max(80)
        .parse(newName ?? "");
      list = { id: newId("sl"), orgId: ctx.org.id, jobId: jobIds.size === 1 ? [...jobIds][0] : undefined, name, applicationIds: [], createdBy: ctx.user.id, createdAt: new Date().toISOString() };
      state.shortlists.push(list);
    }
    for (const id of applicationIds) if (!list.applicationIds.includes(id)) list.applicationIds.push(id);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "shortlist.updated", targetType: "shortlist", targetId: list.id, detail: `Added ${applicationIds.length}` });
    commit();
    revalidatePath("/employer", "layout");
    return { shortlistId: list.id };
  });
}

export async function toggleMarkedForReview(applicationId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("applications:view");
    const { app } = await loadApp(ctx, applicationId);
    app.markedForReview = !app.markedForReview;
    await getHiringRepo().upsertApplication(app);
    if (dataMode() === "demo") commit();
    revalidatePath("/employer", "layout");
    return undefined;
  });
}
