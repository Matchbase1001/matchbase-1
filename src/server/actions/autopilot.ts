"use server";

import { revalidatePath } from "next/cache";
import { autopilotAction, type AutopilotSettings } from "@/lib/interviews/autopilot";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { loadApplicationsSource } from "@/server/queries/hiring-data";
import { parseApplicationFilters, queryApplications } from "@/server/queries/applications";
import { freeSeats, loadAutopilot, saveAutopilot } from "@/server/services/interview-days";
import { bulkRequestMissingInfo } from "./applications";
import { inviteToBookInterview } from "./interview-booking";
import { run, UserFacingError, type ActionResult } from "./result";

async function jobFor(jobId: string, perm: "interviews:manage" | "applications:view" = "interviews:manage") {
  const ctx = await requireEmployer(perm);
  const job = assertJobAccess(ctx, (await getHiringRepo().getJob(ctx.org.id, jobId)) ?? undefined);
  return { ctx, job };
}

export async function getAutopilot(jobId: string): Promise<ActionResult<Omit<AutopilotSettings, "invited"> & { invitedCount: number }>> {
  return run(async () => {
    const { ctx, job } = await jobFor(jobId, "applications:view");
    const s = await loadAutopilot(ctx.org.id, job.id);
    return { enabled: s.enabled, minScore: s.minScore, askMissing: s.askMissing, lastRunAt: s.lastRunAt, invitedCount: s.invited.length };
  });
}

export async function setAutopilot(input: { jobId: string; enabled: boolean; minScore: number; askMissing: boolean }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { ctx, job } = await jobFor(input.jobId);
    if (!(input.minScore >= 0 && input.minScore <= 100)) throw new UserFacingError("The score bar must be 0 to 100.");
    const s = await loadAutopilot(ctx.org.id, job.id);
    await saveAutopilot(ctx.org.id, job.id, { ...s, enabled: input.enabled, minScore: Math.round(input.minScore), askMissing: input.askMissing });
    revalidatePath(`/employer/jobs/${job.id}`);
  });
}

/**
 * Go through everyone already in the list, best match first: invite the
 * strongest to book (no more than the free seats allow, with a small margin
 * for no-shows), and ask the missing questions where must-haves are unknown.
 */
export async function runAutopilot(jobId: string): Promise<ActionResult<{ invited: number; asked: number; seatsLeft: number }>> {
  return run(async () => {
    const { ctx, job } = await jobFor(jobId);
    const s = await loadAutopilot(ctx.org.id, job.id);
    if (!s.enabled) throw new UserFacingError("Turn Autopilot on first.");
    const f = parseApplicationFilters({ sort: "score" }, job.id);
    const source = dataMode() === "demo" ? undefined : await loadApplicationsSource(ctx, job.id);
    const { allRows } = queryApplications(ctx, { ...f, page: 1, pageSize: 1_000_000 }, source);
    const all = await getHiringRepo().listInterviews(ctx.org.id, { status: ["proposed", "confirmed", "reschedule_requested"] });
    const booked = new Map<string, number>();
    for (const i of all) if (i.jobId === job.id) booked.set(i.scheduledAt, (booked.get(i.scheduledAt) ?? 0) + 1);
    const seats = await freeSeats(ctx.org.id, job.id, booked);
    const already = new Set(s.invited);
    const open = allRows.filter((r) => r.stage !== "closed" && r.stage !== "hired" && r.stage !== "offer");
    // Invited but not booked yet still compete for the free seats; allow 25% extra for people who never book.
    const bookedApps = new Set(all.filter((i) => i.jobId === job.id).map((i) => i.applicationId));
    const waiting = open.filter((r) => already.has(r.id) && !bookedApps.has(r.id)).length;
    const budget = Math.max(0, Math.ceil(seats * 1.25) - waiting);
    const toInvite = open.filter((r) => !already.has(r.id) && autopilotAction(s, { essential: r.essential, preferenceScore: r.score }) === "invite").slice(0, Math.min(budget, 500));
    const toAsk = open.filter((r) => autopilotAction(s, { essential: r.essential, preferenceScore: r.score }) === "ask" && !r.pendingClarifications).slice(0, 500);
    let invited = 0;
    if (toInvite.length && seats > 0) {
      const res = await inviteToBookInterview({ applicationIds: toInvite.map((r) => r.id) });
      if (!res.ok) throw new UserFacingError(res.error);
      invited = res.data!.invited;
      s.invited = [...s.invited, ...toInvite.map((r) => r.id)];
    }
    let asked = 0;
    if (toAsk.length) {
      const res = await bulkRequestMissingInfo(toAsk.map((r) => r.id));
      if (res.ok) asked = toAsk.length;
    }
    s.lastRunAt = new Date().toISOString();
    await saveAutopilot(ctx.org.id, job.id, s);
    revalidatePath(`/employer/jobs/${job.id}`);
    return { invited, asked, seatsLeft: seats };
  });
}
