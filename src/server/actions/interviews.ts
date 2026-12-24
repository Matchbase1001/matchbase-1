"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zonedLocalToUtc } from "@/lib/domain/tz";
import { assertJobAccess, requireCandidate, requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { moveStage } from "@/server/services/clarifications";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const scheduleSchema = z.object({
  local: z.string().min(1, "Choose a date and time."),
  durationMinutes: z.number().int().min(10).max(480),
  format: z.enum(["video", "phone", "onsite"]),
  locationOrLink: z.string().trim().min(2, "Add a location, phone number or meeting link.").max(300),
  interviewerIds: z.array(z.string()).min(1, "Choose at least one interviewer.").max(8),
});

export type ScheduleInput = z.input<typeof scheduleSchema>;

function refresh(applicationId?: string) {
  revalidatePath("/employer/interviews");
  if (applicationId) revalidatePath(`/employer/candidates/${applicationId}`);
  revalidatePath("/candidate", "layout");
}

export async function scheduleInterview(applicationId: string, input: ScheduleInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("interviews:manage");
    const repo = getHiringRepo();
    const app = await repo.getApplication(ctx.org.id, applicationId);
    const job = assertJobAccess(ctx, app ? (await repo.getJob(ctx.org.id, app.jobId)) ?? undefined : undefined);
    if (!app || app.stage === "closed" || app.stage === "hired") throw new UserFacingError("Interviews can only be scheduled for active applications.");
    const v = scheduleSchema.parse(input);
    const tz = ctx.org.settings.timezone;
    const scheduledAt = zonedLocalToUtc(v.local, tz);
    if (!scheduledAt) throw new UserFacingError("That date and time isn't valid.");
    if (Date.parse(scheduledAt) < Date.now()) throw new UserFacingError("Choose a time in the future.");
    if (dataMode() === "demo") {
      const members = new Set(db().members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
      if (v.interviewerIds.some((id) => !members.has(id))) throw new UserFacingError("Interviewers must be members of your organisation.");
    }

    const now = new Date().toISOString();
    const id = newId("int");
    await repo.insertInterview({
      id,
      orgId: ctx.org.id,
      jobId: job.id,
      applicationId: app.id,
      candidateId: app.candidateId,
      scheduledAt,
      durationMinutes: v.durationMinutes,
      timezone: tz,
      format: v.format,
      locationOrLink: v.locationOrLink,
      interviewerIds: v.interviewerIds,
      status: "proposed",
      feedback: [],
      calendarSync: "not_connected",
      createdAt: now,
      updatedAt: now,
    });
    if (app.stage !== "interview" && app.stage !== "offer") {
      moveStage(app, "interview", ctx.user.id, "Interview proposed");
      await repo.upsertApplication(app);
    }
    const cand = await repo.getCandidate(app.candidateId);
    if (cand?.userId) {
      await emitNotification({
        userId: cand.userId,
        orgId: ctx.org.id,
        kind: "interview",
        section: "job_search",
        title: `Interview proposed: ${job.title}`,
        body: `${ctx.org.name} — please confirm or ask to reschedule`,
        href: "/candidate/applications",
        idempotencyKey: `interview.scheduled:${id}:cand`,
      });
    }
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "interview.scheduled",
      targetType: "application",
      targetId: app.id,
      idempotencyKey: `audit:interview.scheduled:${id}`,
    });
    if (dataMode() === "demo") commit([job.id]);
    refresh(app.id);
    return { id };
  });
}

export async function setInterviewStatus(interviewId: string, status: "completed" | "cancelled"): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("interviews:manage");
    const repo = getHiringRepo();
    const i = await repo.getInterview(ctx.org.id, interviewId);
    if (!i) throw new UserFacingError("Interview not found.");
    assertJobAccess(ctx, (await repo.getJob(ctx.org.id, i.jobId)) ?? undefined);
    if (i.status === "cancelled" || i.status === "completed") throw new UserFacingError("This interview is already closed.");
    i.status = z.enum(["completed", "cancelled"]).parse(status);
    i.updatedAt = new Date().toISOString();
    await repo.upsertInterview(i);
    if (status === "cancelled") {
      const cand = await repo.getCandidate(i.candidateId);
      if (cand?.userId) {
        const job = await repo.getJob(ctx.org.id, i.jobId);
        await emitNotification({
          userId: cand.userId,
          orgId: ctx.org.id,
          kind: "interview",
          title: "Interview cancelled",
          body: job?.title ?? "",
          href: "/candidate/applications",
          idempotencyKey: `interview.cancelled:${i.id}:cand`,
        });
      }
    }
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: `interview.${status}`,
      targetType: "interview",
      targetId: i.id,
      idempotencyKey: `audit:interview.${status}:${i.id}`,
    });
    if (dataMode() === "demo") commit();
    refresh(i.applicationId);
    return undefined;
  });
}

export async function addInterviewFeedback(
  interviewId: string,
  recommendation: "strong_yes" | "yes" | "no" | "strong_no",
  notes: string,
): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("feedback:write");
    const repo = getHiringRepo();
    const i = await repo.getInterview(ctx.org.id, interviewId);
    if (!i) throw new UserFacingError("Interview not found.");
    assertJobAccess(ctx, (await repo.getJob(ctx.org.id, i.jobId)) ?? undefined);
    const text = z.string().trim().min(10, "Add at least a sentence of job-related feedback.").max(3000).parse(notes);
    i.feedback = i.feedback.filter((f) => f.authorId !== ctx.user.id);
    i.feedback.push({
      id: newId("fb"),
      authorId: ctx.user.id,
      recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]).parse(recommendation),
      notes: text,
      at: new Date().toISOString(),
    });
    i.updatedAt = new Date().toISOString();
    await repo.upsertInterview(i);
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "interview.feedback",
      targetType: "interview",
      targetId: i.id,
      idempotencyKey: `audit:interview.feedback:${i.id}:${ctx.user.id}:${i.updatedAt}`,
    });
    if (dataMode() === "demo") commit();
    refresh(i.applicationId);
    return undefined;
  });
}

export async function respondToInterview(
  interviewId: string,
  response: "confirmed" | "reschedule_requested",
  message?: string,
): Promise<ActionResult> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const repo = getHiringRepo();
    const i = await repo.getInterviewById(interviewId);
    if (!i || i.candidateId !== candidate.id) throw new UserFacingError("Interview not found.");
    if (i.status !== "proposed" && i.status !== "confirmed") throw new UserFacingError("This interview can no longer be changed.");
    i.status = z.enum(["confirmed", "reschedule_requested"]).parse(response);
    i.updatedAt = new Date().toISOString();
    await repo.upsertInterview(i);
    const note = (message ?? "").trim().slice(0, 500);
    const job = await repo.getJobById(i.jobId);
    for (const userId of i.interviewerIds) {
      await emitNotification({
        userId,
        orgId: i.orgId,
        kind: "interview",
        section: "hiring",
        title: response === "confirmed" ? `${candidate.preferredName} confirmed their interview` : `${candidate.preferredName} asked to reschedule`,
        body: note || (job?.title ?? ""),
        href: "/employer/interviews",
        actionRequired: response === "reschedule_requested",
        idempotencyKey: `interview.${response}:${i.id}:${userId}`,
      });
    }
    await recordAuditEvent({
      orgId: i.orgId,
      actorId: user.id,
      action: `interview.${response}`,
      targetType: "interview",
      targetId: i.id,
      detail: note || undefined,
      idempotencyKey: `audit:interview.${response}:${i.id}`,
    });
    if (dataMode() === "demo") commit();
    refresh(i.applicationId);
    return undefined;
  });
}

/**
 * Interview-day scoring sheet: 1–5 for each of the job's must-haves and
 * priorities, an overall recommendation and notes. Saved as this
 * interviewer's feedback; the interview is marked done.
 */
export async function submitScoreSheet(input: {
  interviewId: string;
  scores: { label: string; score: number }[];
  recommendation: "strong_yes" | "yes" | "no" | "strong_no";
  notes: string;
}): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const scores = input.scores.filter((s) => s.score >= 1 && s.score <= 5).slice(0, 30);
    if (!scores.length) throw new UserFacingError("Score at least one item.");
    const avg = scores.reduce((t, s) => t + s.score, 0) / scores.length;
    const text = `Interview scores (average ${avg.toFixed(1)}/5):\n${scores.map((s) => `• ${s.label}: ${s.score}/5`).join("\n")}${input.notes.trim() ? `\n\n${input.notes.trim()}` : ""}`;
    const fb = await addInterviewFeedback(input.interviewId, input.recommendation, text);
    if (!fb.ok) throw new UserFacingError(fb.error);
    const done = await setInterviewStatus(input.interviewId, "completed");
    if (!done.ok) throw new UserFacingError(done.error);
  });
}
