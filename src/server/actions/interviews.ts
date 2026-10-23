"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zonedLocalToUtc } from "@/lib/domain/tz";
import { assertJobAccess, requireCandidate, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit, notify } from "@/server/services/audit";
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
    const state = db();
    const app = state.applications.find((a) => a.id === applicationId);
    const job = assertJobAccess(ctx, app ? state.jobs.find((j) => j.id === app.jobId) : undefined);
    if (!app || app.stage === "closed" || app.stage === "hired") throw new UserFacingError("Interviews can only be scheduled for active applications.");
    const v = scheduleSchema.parse(input);
    const tz = ctx.org.settings.timezone;
    const scheduledAt = zonedLocalToUtc(v.local, tz);
    if (!scheduledAt) throw new UserFacingError("That date and time isn't valid.");
    if (Date.parse(scheduledAt) < Date.now()) throw new UserFacingError("Choose a time in the future.");
    const members = new Set(state.members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
    if (v.interviewerIds.some((id) => !members.has(id))) throw new UserFacingError("Interviewers must be members of your organisation.");

    const now = new Date().toISOString();
    const id = newId("int");
    state.interviews.push({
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
    if (app.stage !== "interview" && app.stage !== "offer") moveStage(app, "interview", ctx.user.id, "Interview proposed");
    const cand = state.candidates.find((c) => c.id === app.candidateId);
    if (cand?.userId)
      notify({
        userId: cand.userId,
        kind: "interview",
        section: "job_search",
        title: `Interview proposed: ${job.title}`,
        body: `${ctx.org.name} — please confirm or ask to reschedule`,
        href: "/candidate/applications",
      });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "interview.scheduled", targetType: "application", targetId: app.id });
    commit([job.id]);
    refresh(app.id);
    return { id };
  });
}

export async function setInterviewStatus(interviewId: string, status: "completed" | "cancelled"): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("interviews:manage");
    const state = db();
    const i = state.interviews.find((x) => x.id === interviewId && x.orgId === ctx.org.id);
    if (!i) throw new UserFacingError("Interview not found.");
    assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === i.jobId),
    );
    if (i.status === "cancelled" || i.status === "completed") throw new UserFacingError("This interview is already closed.");
    i.status = z.enum(["completed", "cancelled"]).parse(status);
    i.updatedAt = new Date().toISOString();
    if (status === "cancelled") {
      const cand = state.candidates.find((c) => c.id === i.candidateId);
      if (cand?.userId) notify({ userId: cand.userId, kind: "interview", title: "Interview cancelled", body: state.jobs.find((j) => j.id === i.jobId)?.title ?? "", href: "/candidate/applications" });
    }
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: `interview.${status}`, targetType: "interview", targetId: i.id });
    commit();
    refresh(i.applicationId);
    return undefined;
  });
}

export async function addInterviewFeedback(interviewId: string, recommendation: "strong_yes" | "yes" | "no" | "strong_no", notes: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("feedback:write");
    const state = db();
    const i = state.interviews.find((x) => x.id === interviewId && x.orgId === ctx.org.id);
    if (!i) throw new UserFacingError("Interview not found.");
    assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === i.jobId),
    );
    const text = z.string().trim().min(10, "Add at least a sentence of job-related feedback.").max(3000).parse(notes);
    i.feedback = i.feedback.filter((f) => f.authorId !== ctx.user.id);
    i.feedback.push({ id: newId("fb"), authorId: ctx.user.id, recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]).parse(recommendation), notes: text, at: new Date().toISOString() });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "interview.feedback", targetType: "interview", targetId: i.id });
    commit();
    refresh(i.applicationId);
    return undefined;
  });
}

export async function respondToInterview(interviewId: string, response: "confirmed" | "reschedule_requested", message?: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const state = db();
    const i = state.interviews.find((x) => x.id === interviewId && x.candidateId === candidate.id);
    if (!i) throw new UserFacingError("Interview not found.");
    if (i.status !== "proposed" && i.status !== "confirmed") throw new UserFacingError("This interview can no longer be changed.");
    i.status = z.enum(["confirmed", "reschedule_requested"]).parse(response);
    i.updatedAt = new Date().toISOString();
    const note = (message ?? "").trim().slice(0, 500);
    const job = state.jobs.find((j) => j.id === i.jobId);
    for (const userId of i.interviewerIds) {
      notify({
        userId,
        kind: "interview",
        section: "hiring",
        title: response === "confirmed" ? `${candidate.preferredName} confirmed their interview` : `${candidate.preferredName} asked to reschedule`,
        body: note || (job?.title ?? ""),
        href: "/employer/interviews",
        actionRequired: response === "reschedule_requested",
      });
    }
    audit({ orgId: i.orgId, actorId: user.id, action: `interview.${response}`, targetType: "interview", targetId: i.id, detail: note || undefined });
    commit();
    refresh(i.applicationId);
    return undefined;
  });
}
