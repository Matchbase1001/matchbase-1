"use server";

/**
 * Close applications with a kind message. Every applicant hears back (in the
 * app, by phone push and by email) instead of waiting forever. Used for the
 * people a job won't progress, for example once the BTS roles are filled.
 */
import { requireEmployer } from "@/server/auth/session";
import { getHiringRepo } from "@/server/db";
import { mapLimit } from "@/server/db/paging";
import { sendPlainEmail } from "@/server/services/interview-days";
import { emitNotification } from "@/server/services/notifications";
import { moveApplicationStage } from "./applications";
import { run, UserFacingError, type ActionResult } from "./result";

const DEFAULT_CLOSING_MESSAGE =
  "Thank you for applying and for your time. We've filled this role and won't be taking your application further this time. We'd love you to apply again for future roles.";

export async function closeWithKindMessage(input: { applicationIds: string[]; message?: string }): Promise<ActionResult<{ closed: number; emailed: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("applications:move");
    const ids = [...new Set(input.applicationIds)].slice(0, 500);
    const message = (input.message?.trim() || DEFAULT_CLOSING_MESSAGE).slice(0, 1200);
    const repo = getHiringRepo();
    // Remember who still needs a message before closing (already-closed people are not messaged again).
    const targets: { candidateId: string; jobId: string; appId: string }[] = [];
    for (const id of ids) {
      const app = await repo.getApplication(ctx.org.id, id);
      if (app && app.stage !== "closed" && app.stage !== "hired" && app.stage !== "offer") targets.push({ candidateId: app.candidateId, jobId: app.jobId, appId: app.id });
    }
    if (!targets.length) return { closed: 0, emailed: 0 };
    const moved = await moveApplicationStage(
      targets.map((t) => t.appId),
      "closed",
      "Closed with a message to the applicant",
    );
    if (!moved.ok) throw new UserFacingError(moved.error);
    let emailed = 0;
    const titles = new Map<string, string>();
    await mapLimit(targets, 10, async (t) => {
      if (!titles.has(t.jobId)) titles.set(t.jobId, (await repo.getJob(ctx.org.id, t.jobId))?.title ?? "the role");
      const title = titles.get(t.jobId)!;
      const cand = await repo.getCandidate(t.candidateId);
      if (cand?.userId)
        await emitNotification({
          userId: cand.userId,
          orgId: ctx.org.id,
          kind: "status_change",
          section: "job_search",
          title: `Update on ${title}`,
          body: message,
          href: "/candidate/applications",
          idempotencyKey: `application.closed-kindly:${t.appId}`,
        }).catch(() => undefined);
      if (cand?.email && (await sendPlainEmail(cand.email, `Your application for ${title} at ${ctx.org.name}`, `Hi${cand.fullName ? ` ${cand.fullName.split(" ")[0]}` : ""},\n\n${message}\n\n${ctx.org.name}\n(sent with Matchbase)`))) emailed++;
    });
    return { closed: moved.data!.moved, emailed };
  });
}
