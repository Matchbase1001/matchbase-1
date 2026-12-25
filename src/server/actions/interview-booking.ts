"use server";

import { revalidatePath } from "next/cache";
import { brand } from "@/config/brand";
import { slotsOf, validateDay, type InterviewDay, type Slot } from "@/lib/interviews/booking";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { createSupabaseHiringRepo, dataMode, getHiringRepo } from "@/server/db";
import type { HiringRepo } from "@/server/db/hiring-repo";
import { commit } from "@/server/demo/store";
import { moveStage } from "@/server/services/clarifications";
import { bookingToken, deleteInterviewDay, orgNameForBooking, recordCheckIn, listInterviewDays, readBookingToken, saveInterviewDay, sendPlainEmail } from "@/server/services/interview-days";
import { emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const LIVE_INTERVIEW = new Set(["proposed", "confirmed", "reschedule_requested"]);

async function jobFor(jobId: string) {
  const ctx = await requireEmployer("interviews:manage");
  const job = assertJobAccess(ctx, (await getHiringRepo().getJob(ctx.org.id, jobId)) ?? undefined);
  return { ctx, job };
}

/**
 * The booking page is opened by applicants who may not be signed in. The
 * signed link is the proof of who they are, so after it is checked the page
 * reads and writes with the server's access, limited to that one application.
 */
const linkRepo = (): HiringRepo => (dataMode() === "demo" ? getHiringRepo() : createSupabaseHiringRepo({ useServiceRole: true }));

/** How many are booked in each slot (by start time) for a job. */
async function bookedCounts(orgId: string, jobId: string, repo: HiringRepo = getHiringRepo()): Promise<Map<string, number>> {
  const all = await repo.listInterviews(orgId, { status: ["proposed", "confirmed", "reschedule_requested"] });
  const m = new Map<string, number>();
  for (const i of all) if (i.jobId === jobId) m.set(i.scheduledAt, (m.get(i.scheduledAt) ?? 0) + 1);
  return m;
}

export async function interviewDaysForJob(jobId: string) {
  return run(async () => {
    const { ctx, job } = await jobFor(jobId);
    const days = (await listInterviewDays(ctx.org.id, job.id)).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    const booked = await bookedCounts(ctx.org.id, job.id);
    return {
      days: days.map((d) => {
        const slots = slotsOf(d);
        const taken = slots.reduce((t, s) => t + (booked.get(s.startsAt) ?? 0), 0);
        return { ...d, slots: slots.length, seats: slots.length * d.capacity, booked: taken };
      }),
    };
  });
}

export async function addInterviewDay(input: { jobId: string; date: string; start: number; end: number; slotMinutes: number; capacity: number; format: InterviewDay["format"]; locationOrLink: string }) {
  return run(async () => {
    const { ctx, job } = await jobFor(input.jobId);
    const err = validateDay(input);
    if (err) throw new UserFacingError(err);
    if (!["video", "phone", "onsite"].includes(input.format)) throw new UserFacingError("Choose in person, video or phone.");
    const day: InterviewDay = {
      id: newId("ivd"),
      orgId: ctx.org.id,
      jobId: job.id,
      date: input.date,
      start: Math.round(input.start),
      end: Math.round(input.end),
      slotMinutes: Math.round(input.slotMinutes),
      capacity: Math.round(input.capacity),
      format: input.format,
      locationOrLink: input.locationOrLink.trim().slice(0, 300),
      interviewerIds: [ctx.user.id],
      timezone: ctx.org.settings.timezone || "Australia/Melbourne",
      createdAt: new Date().toISOString(),
    };
    await saveInterviewDay(day);
    revalidatePath(`/employer/jobs/${job.id}`);
    return { id: day.id };
  });
}

export async function removeInterviewDay(input: { jobId: string; dayId: string }) {
  return run(async () => {
    const { ctx, job } = await jobFor(input.jobId);
    await deleteInterviewDay(ctx.org.id, input.dayId);
    revalidatePath(`/employer/jobs/${job.id}`);
    return { ok: true };
  });
}

/** Send selected applicants their private booking link (notification, phone push, and email when set up). */
export async function inviteToBookInterview(input: { applicationIds: string[] }): Promise<ActionResult<{ invited: number; emailed: number; skipped: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("interviews:manage");
    const repo = getHiringRepo();
    let invited = 0,
      emailed = 0,
      skipped = 0;
    const daysByJob = new Map<string, InterviewDay[]>();
    const one = async (id: string) => {
      const app = await repo.getApplication(ctx.org.id, id);
      if (!app || app.stage === "closed" || app.stage === "hired") {
        skipped++;
        return;
      }
      if (!daysByJob.has(app.jobId)) daysByJob.set(app.jobId, await listInterviewDays(ctx.org.id, app.jobId));
      if (!daysByJob.get(app.jobId)!.length) throw new UserFacingError("Add an interview day to this job first (on the job's page), then invite people to book.");
      const job = await repo.getJob(ctx.org.id, app.jobId);
      const cand = await repo.getCandidate(app.candidateId);
      const path = `/book/${bookingToken(ctx.org.id, app.id)}`;
      if (cand?.userId) {
        await emitNotification({
          userId: cand.userId,
          orgId: ctx.org.id,
          kind: "interview",
          section: "job_search",
          title: `Book your interview: ${job?.title ?? "your application"}`,
          body: `${ctx.org.name} would like to interview you. Pick a time that suits you.`,
          href: path,
          actionRequired: true,
          idempotencyKey: `interview.book-invite:${app.id}`,
        });
      }
      const email = cand?.email || (app as { contactEmail?: string }).contactEmail;
      if (email && (await sendPlainEmail(email, `Book your interview with ${ctx.org.name}`, `Hi${cand?.fullName ? ` ${cand.fullName.split(" ")[0]}` : ""},\n\n${ctx.org.name} would like to interview you for ${job?.title ?? "the role you applied for"}.\n\nPick a time that suits you here:\n${brand.siteUrl.replace(/\/$/, "")}${path}\n\nThe link is just for you and works for 30 days.\n\nMatchbase`))) emailed++;
      if (app.stage !== "interview" && app.stage !== "offer") {
        moveStage(app, "interview", ctx.user.id, "Invited to book an interview");
        await repo.upsertApplication(app);
      }
      invited++;
    };
    // Ten at a time: each invite is a notification, a phone push and an email.
    const ids = input.applicationIds.slice(0, 500);
    for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(one));
    await recordAuditEvent({ orgId: ctx.org.id, actorId: ctx.user.id, action: "interview.book_invited", targetType: "organisation", targetId: ctx.org.id, idempotencyKey: `audit:interview.book_invited:${newId("a")}` });
    if (dataMode() === "demo") commit();
    revalidatePath("/employer/interviews");
    return { invited, emailed, skipped };
  });
}

/* ───────── Public booking page (no sign-in: the link is the key) ───────── */

export async function bookingView(token: string) {
  return run(async () => {
    const t = readBookingToken(token);
    if (!t) throw new UserFacingError("This booking link has expired or isn't valid. Ask the employer for a new one.");
    const repo = linkRepo();
    const app = await repo.getApplication(t.orgId, t.applicationId);
    if (!app) throw new UserFacingError("This application is no longer open.");
    const job = await repo.getJob(t.orgId, app.jobId);
    const days = await listInterviewDays(t.orgId, app.jobId);
    const booked = await bookedCounts(t.orgId, app.jobId, repo);
    const mine = (await repo.listInterviews(t.orgId, { applicationId: app.id })).find((i) => LIVE_INTERVIEW.has(i.status));
    const now = Date.now() + 60 * 60_000;
    const slots: (Slot & { left: number; format: string; place: string; timezone: string })[] = [];
    for (const d of days)
      for (const s of slotsOf(d)) {
        if (Date.parse(s.startsAt) < now) continue;
        const left = d.capacity - (booked.get(s.startsAt) ?? 0);
        if (left > 0 || mine?.scheduledAt === s.startsAt) slots.push({ ...s, left: Math.max(0, left), format: d.format, place: d.locationOrLink, timezone: d.timezone });
      }
    slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return {
      orgName: await orgNameForBooking(t.orgId),
      jobTitle: job?.title ?? "Interview",
      closed: app.stage === "closed" || app.stage === "hired",
      booked: mine ? { startsAt: mine.scheduledAt, format: mine.format, place: mine.locationOrLink, timezone: mine.timezone } : null,
      slots: slots.slice(0, 400),
    };
  });
}

export async function bookInterview(input: { token: string; startsAt: string }) {
  return run(async () => {
    const t = readBookingToken(input.token);
    if (!t) throw new UserFacingError("This booking link has expired or isn't valid.");
    const repo = linkRepo();
    const app = await repo.getApplication(t.orgId, t.applicationId);
    if (!app || app.stage === "closed" || app.stage === "hired") throw new UserFacingError("This application is no longer open.");
    const days = await listInterviewDays(t.orgId, app.jobId);
    const found = days.flatMap((d) => slotsOf(d).map((s) => ({ s, d }))).find((x) => x.s.startsAt === input.startsAt);
    if (!found || Date.parse(found.s.startsAt) < Date.now()) throw new UserFacingError("That time isn't available any more. Pick another.");
    const count = async () => (await bookedCounts(t.orgId, app.jobId, repo)).get(found.s.startsAt) ?? 0;
    if ((await count()) >= found.d.capacity) throw new UserFacingError("Someone just took the last place at that time. Pick another.");
    const existing = (await repo.listInterviews(t.orgId, { applicationId: app.id })).filter((i) => LIVE_INTERVIEW.has(i.status));
    const now = new Date().toISOString();
    const id = newId("int");
    await repo.insertInterview({
      id,
      orgId: t.orgId,
      jobId: app.jobId,
      applicationId: app.id,
      candidateId: app.candidateId,
      scheduledAt: found.s.startsAt,
      durationMinutes: found.d.slotMinutes,
      timezone: found.d.timezone,
      format: found.d.format,
      locationOrLink: found.d.locationOrLink,
      interviewerIds: found.d.interviewerIds,
      status: "confirmed",
      feedback: [],
      calendarSync: "not_connected",
      createdAt: now,
      updatedAt: now,
    });
    // Two people taking the last seat at the same moment: the later one gives it back.
    if ((await count()) > found.d.capacity) {
      const mineNow = (await repo.listInterviews(t.orgId, { applicationId: app.id })).find((i) => i.id === id);
      if (mineNow) await repo.upsertInterview({ ...mineNow, status: "cancelled", updatedAt: new Date().toISOString() });
      throw new UserFacingError("Someone just took the last place at that time. Pick another.");
    }
    for (const old of existing) await repo.upsertInterview({ ...old, status: "cancelled", updatedAt: now });
    if (app.stage !== "interview" && app.stage !== "offer") {
      moveStage(app, "interview", "system", "Booked an interview");
      await repo.upsertApplication(app);
    }
    if (dataMode() === "demo") commit();
    revalidatePath("/employer/interviews");
    return { startsAt: found.s.startsAt, rebooked: existing.length > 0 };
  });
}

/* ───────── Interview day: check-in by QR, then the scoring sheet ───────── */

/** Interviewer scanned the applicant's QR: check them in and return the interview to score. */
export async function checkInByToken(token: string): Promise<ActionResult<{ interviewId: string; candidateName: string; at: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("interviews:manage");
    const t = readBookingToken(token);
    if (!t || t.orgId !== ctx.org.id) throw new UserFacingError("This check-in code isn't for your organisation, or it has expired.");
    const repo = getHiringRepo();
    const i = (await repo.listInterviews(ctx.org.id, { applicationId: t.applicationId })).find((x) => LIVE_INTERVIEW.has(x.status));
    if (!i) throw new UserFacingError("No booked interview for this applicant.");
    const cand = await repo.getCandidate(i.candidateId);
    const at = new Date().toISOString();
    await recordCheckIn({ interviewId: i.id, orgId: ctx.org.id, at, by: ctx.user.id });
    if (i.status !== "confirmed") await repo.upsertInterview({ ...i, status: "confirmed", updatedAt: at });
    if (dataMode() === "demo") commit();
    return { interviewId: i.id, candidateName: cand?.fullName ?? "Applicant", at };
  });
}
