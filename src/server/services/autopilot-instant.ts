import "server-only";
import type { Application, Job } from "@/lib/domain/types";
import { autopilotAction } from "@/lib/interviews/autopilot";
import { createSupabaseHiringRepo, dataMode, getHiringRepo } from "@/server/db";
import { bookingToken, freeSeats, loadAutopilot, saveAutopilot } from "@/server/services/interview-days";
import { matchApplication } from "@/server/services/matching";

/**
 * Right after someone applies: if Autopilot is on for the job, they meet every
 * must-have, score at or above the bar and there's a free interview seat,
 * return their private booking link so they can pick a time immediately.
 * Never throws: a failure here must not undo the application.
 */
export async function instantShortlist(job: Job, app: Application): Promise<string | null> {
  try {
    const s = await loadAutopilot(job.orgId, job.id);
    if (autopilotAction(s, matchApplication(job, app)) !== "invite") return null;
    const repo = dataMode() === "demo" ? getHiringRepo() : createSupabaseHiringRepo({ useServiceRole: true });
    const live = await repo.listInterviews(job.orgId, { status: ["proposed", "confirmed", "reschedule_requested"] });
    const booked = new Map<string, number>();
    for (const i of live) if (i.jobId === job.id) booked.set(i.scheduledAt, (booked.get(i.scheduledAt) ?? 0) + 1);
    if ((await freeSeats(job.orgId, job.id, booked)) <= 0) return null;
    await saveAutopilot(job.orgId, job.id, { ...s, invited: [...s.invited, app.id] });
    return `/book/${bookingToken(job.orgId, app.id)}`;
  } catch {
    return null;
  }
}
