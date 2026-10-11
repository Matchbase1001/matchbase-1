"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { MissingInfo, PipelineStage } from "@/lib/domain/types";
import { missingKey } from "@/lib/matching/evaluate";
import { assertJobAccess, requireEmployer, type EmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { moveStage, requestClarifications } from "@/server/services/clarifications";
import { matchApplication } from "@/server/services/matching";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const STAGES = ["applied", "screening", "clarification", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"] as const;

function loadApp(ctx: EmployerContext, applicationId: string) {
  const state = db();
  const app = state.applications.find((a) => a.id === applicationId);
  const job = assertJobAccess(ctx, app ? state.jobs.find((j) => j.id === app.jobId) : undefined);
  return { app: app!, job };
}

function markReviewed(app: { firstReviewedAt?: string }) {
  app.firstReviewedAt ??= new Date().toISOString();
}

export async function moveApplicationStage(applicationIds: string[], stage: PipelineStage, note?: string): Promise<ActionResult<{ moved: number }>> {
  return run(async () => {
    const target = z.enum(STAGES).parse(stage);
    const ctx = await requireEmployer("applications:move");
    const sensitive = ctx.org.settings.pipelineStages.find((s) => s.id === target)?.sensitive ?? false;
    if (sensitive && !ctx.can("applications:move_sensitive")) throw new UserFacingError("Moving candidates to this stage requires recruiter permissions.");
    if (applicationIds.length === 0 || applicationIds.length > 500) throw new UserFacingError("Select between 1 and 500 applications.");
    const jobIds = new Set<string>();
    let moved = 0;
    for (const id of applicationIds) {
      const { app, job } = loadApp(ctx, id);
      if (app.stage === target) continue;
      moveStage(app, target, ctx.user.id, note?.slice(0, 500));
      markReviewed(app);
      jobIds.add(job.id);
      moved++;
    }
    audit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "application.stage_changed",
      targetType: "application",
      targetId: applicationIds.length === 1 ? applicationIds[0] : `${applicationIds.length} applications`,
      detail: `→ ${target}${note ? ` (${note.slice(0, 120)})` : ""}`,
    });
    commit([...jobIds]);
    revalidatePath("/employer", "layout");
    return { moved };
  });
}

export async function addNote(applicationId: string, body: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("notes:write");
    const text = z.string().trim().min(1, "Write a note first.").max(2000).parse(body);
    const { app } = loadApp(ctx, applicationId);
    app.notes.unshift({ id: newId("note"), authorId: ctx.user.id, body: text, at: new Date().toISOString() });
    markReviewed(app);
    commit();
    revalidatePath(`/employer/candidates/${applicationId}`);
    return undefined;
  });
}

export async function overrideMatch(applicationId: string, decision: "advance" | "hold" | "not_progressing", reason: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("applications:override");
    const d = z.enum(["advance", "hold", "not_progressing"]).parse(decision);
    const why = z.string().trim().min(10, "Please give a reason of at least 10 characters.").max(1000).parse(reason);
    const { app, job } = loadApp(ctx, applicationId);
    app.override = { decision: d, reason: why, by: ctx.user.id, at: new Date().toISOString() };
    markReviewed(app);
    if (d === "advance" && ["applied", "screening", "clarification"].includes(app.stage)) moveStage(app, "ready_for_review", ctx.user.id, `Override: ${why}`);
    if (d === "not_progressing" && ctx.can("applications:move_sensitive")) moveStage(app, "closed", ctx.user.id, `Override: ${why}`);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "application.override", targetType: "application", targetId: app.id, detail: `${d}: ${why}` });
    commit([job.id]);
    revalidatePath(`/employer/candidates/${applicationId}`);
    return undefined;
  });
}

/** Sends targeted clarification questions for selected missing items (identified by missingKey). */
export async function sendClarifications(applicationId: string, keys: string[]): Promise<ActionResult<{ sent: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("clarifications:send");
    const { app, job } = loadApp(ctx, applicationId);
    const result = matchApplication(job, app);
    const wanted = new Set(keys);
    const items: MissingInfo[] = result.missing.filter((m) => wanted.has(missingKey(m)));
    if (items.length === 0) throw new UserFacingError("Choose at least one question to send.");
    markReviewed(app);
    const created = requestClarifications({ job, app, items, createdBy: ctx.user.id, dueDays: ctx.org.settings.clarificationResponseDays });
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
      const { app, job } = loadApp(ctx, id);
      const r = matchApplication(job, app);
      if (!r.missing.length) {
        skipped++;
        continue;
      }
      try {
        sent += requestClarifications({ job, app, items: r.missing, createdBy: ctx.user.id, dueDays: ctx.org.settings.clarificationResponseDays }).length;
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
    const clar = db().clarifications.find((c) => c.id === clarificationId && c.orgId === ctx.org.id);
    if (!clar || clar.status !== "pending") throw new UserFacingError("This clarification is no longer pending.");
    loadApp(ctx, clar.applicationId);
    clar.status = "cancelled";
    commit([clar.jobId]);
    revalidatePath(`/employer/candidates/${clar.applicationId}`);
    return undefined;
  });
}

export async function addToShortlist(applicationIds: string[], shortlistId: string | null, newName?: string): Promise<ActionResult<{ shortlistId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("applications:move");
    const state = db();
    let list = shortlistId ? state.shortlists.find((s) => s.id === shortlistId && s.orgId === ctx.org.id) : undefined;
    if (shortlistId && !list) throw new UserFacingError("Shortlist not found.");
    const jobIds = new Set(applicationIds.map((id) => loadApp(ctx, id).job.id));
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
    const { app } = loadApp(ctx, applicationId);
    app.markedForReview = !app.markedForReview;
    commit();
    revalidatePath(`/employer/candidates/${applicationId}`);
    return undefined;
  });
}
