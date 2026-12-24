"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { brand } from "@/config/brand";
import { REFERENCE_QUESTIONS, type ReferenceCheck } from "@/lib/references";
import { requireEmployer } from "@/server/auth/session";
import { loadApplicationReview } from "@/server/queries/hiring-data";
import { orgNameForBooking, sendPlainEmail } from "@/server/services/interview-days";
import { emitNotification } from "@/server/services/notifications";
import { getReference, listReferences, readReferenceToken, referenceToken, saveReference } from "@/server/services/references";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

export async function referencesFor(applicationId: string) {
  return run(async () => {
    const ctx = await requireEmployer("applications:view");
    await loadApplicationReview(ctx, applicationId);
    return { references: (await listReferences(ctx.org.id, applicationId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  });
}

const RequestInput = z.object({
  applicationId: z.string().min(1),
  refereeName: z.string().trim().min(2, "Add the referee's name.").max(120),
  refereeEmail: z.string().trim().toLowerCase().email("Add a valid email for the referee."),
  relationship: z.string().trim().max(120).default(""),
});

export async function requestReference(input: z.input<typeof RequestInput>): Promise<ActionResult<{ emailed: boolean; link: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("applications:move");
    const v = RequestInput.parse(input);
    const review = await loadApplicationReview(ctx, v.applicationId);
    const r: ReferenceCheck = {
      id: newId("ref"),
      orgId: ctx.org.id,
      applicationId: v.applicationId,
      refereeName: v.refereeName,
      refereeEmail: v.refereeEmail,
      relationship: v.relationship,
      status: "requested",
      answers: {},
      requestedBy: ctx.user.id,
      createdAt: new Date().toISOString(),
    };
    await saveReference(r);
    const link = `${brand.siteUrl.replace(/\/$/, "")}/reference/${referenceToken(r.id)}`;
    const first = review.candidate.preferredName || review.candidate.fullName.split(" ")[0];
    const emailed = await sendPlainEmail(
      v.refereeEmail,
      `Reference for ${first} (${review.job.title} at ${ctx.org.name})`,
      `Hi ${v.refereeName.split(" ")[0]},\n\n${review.candidate.fullName} has applied for ${review.job.title} at ${ctx.org.name} and gave you as a referee.\n\nCould you answer six short questions? It takes about two minutes:\n${link}\n\nThank you,\n${ctx.org.name}\n(sent with Matchbase)`,
    );
    revalidatePath(`/employer/candidates/${v.applicationId}`);
    return { emailed, link };
  });
}

/* ───────── Referee page (no sign-in: the link is the key) ───────── */

export async function referenceView(token: string) {
  return run(async () => {
    const id = readReferenceToken(token);
    const r = id ? await getReference(id) : null;
    if (!r) throw new UserFacingError("This reference link has expired or isn't valid.");
    return { refereeName: r.refereeName, orgName: await orgNameForBooking(r.orgId), done: r.status === "completed", questions: REFERENCE_QUESTIONS };
  });
}

export async function submitReference(input: { token: string; answers: Record<string, string> }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const id = readReferenceToken(input.token);
    const r = id ? await getReference(id) : null;
    if (!r) throw new UserFacingError("This reference link has expired or isn't valid.");
    if (r.status === "completed") throw new UserFacingError("Thanks, this reference has already been sent.");
    const answers: ReferenceCheck["answers"] = {};
    for (const q of REFERENCE_QUESTIONS) {
      const a = String(input.answers[q.id] ?? "").trim().slice(0, 2000);
      if (!a) throw new UserFacingError(`Please answer: ${q.label}`);
      if (q.kind === "rating" && !["1", "2", "3", "4", "5"].includes(a)) throw new UserFacingError(`Choose 1 to 5 for: ${q.label}`);
      answers[q.id] = a;
    }
    await saveReference({ ...r, answers, status: "completed", completedAt: new Date().toISOString() });
    await emitNotification({
      userId: r.requestedBy,
      orgId: r.orgId,
      kind: "system",
      section: "hiring",
      title: `Reference received from ${r.refereeName}`,
      body: "Open the applicant to read it.",
      href: `/employer/candidates/${r.applicationId}`,
      idempotencyKey: `reference.completed:${r.id}`,
    }).catch(() => undefined);
  });
}
