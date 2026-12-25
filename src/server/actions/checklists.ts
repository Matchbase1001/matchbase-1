"use server";

import { pruneRuns, validateChecklist, type Checklist } from "@/lib/workforce/checklists";
import { zonedParts } from "@/lib/workforce/intervals";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { listEmploymentsForUser } from "@/server/queries/workplace";
import { deleteChecklist, listChecklists, saveChecklist } from "@/server/services/checklists";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const today = (tz?: string) => zonedParts(new Date(), tz || "Australia/Melbourne").date;

/** Where this person can see checklists: workplaces they work at, or every workspace they manage. */
async function scope(workplaceId?: string) {
  const session = await getSessionUser();
  if (!session) throw new UserFacingError("Sign in required.");
  const ctx = await requireEmployer("roster:view").catch(() => null);
  if (ctx) {
    const places = (ctx.org.workplaces ?? []).filter((w) => !workplaceId || w.id === workplaceId);
    return { name: session.user.name, manager: ctx.can("roster:edit"), orgId: ctx.org.id, places: places.map((w) => ({ id: w.id, label: w.label, tz: w.timezone })) };
  }
  const emps = (await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId })).filter((e) => e.status === "active" || e.status === "onboarding");
  const e = emps[0];
  if (!e) throw new UserFacingError("Checklists appear once you're on a team.");
  const ids = e.workplaceIds.filter((w) => !workplaceId || w === workplaceId);
  return { name: session.user.name, manager: false, orgId: e.orgId, places: ids.map((id) => ({ id, label: "", tz: undefined as string | undefined })) };
}

export async function todaysChecklists(input: { workplaceId?: string }) {
  return run(async () => {
    const s = await scope(input.workplaceId);
    const list = await listChecklists(s.orgId, s.places.map((p) => p.id));
    return {
      canManage: s.manager,
      checklists: list
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((c) => {
          const d = today(s.places.find((p) => p.id === c.workplaceId)?.tz);
          const ticks = c.runs[d] ?? {};
          return { id: c.id, workplaceId: c.workplaceId, title: c.title, date: d, items: c.items.map((text, i) => ({ text, done: ticks[String(i)] ?? null })), doneCount: Object.keys(ticks).length };
        }),
    };
  });
}

export async function tickChecklistItem(input: { checklistId: string; index: number; done: boolean }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const s = await scope();
    const c = (await listChecklists(s.orgId, s.places.map((p) => p.id))).find((x) => x.id === input.checklistId);
    if (!c) throw new UserFacingError("Checklist not found.");
    if (!(input.index >= 0 && input.index < c.items.length)) throw new UserFacingError("Item not found.");
    const d = today(s.places.find((p) => p.id === c.workplaceId)?.tz);
    const day = { ...(c.runs[d] ?? {}) };
    if (input.done) day[String(input.index)] = { by: s.name, at: new Date().toISOString() };
    else delete day[String(input.index)];
    await saveChecklist({ ...c, runs: pruneRuns({ ...c.runs, [d]: day }, d) });
  });
}

export async function createChecklist(input: { workplaceId: string; title: string; items: string[] }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!(ctx.org.workplaces ?? []).some((w) => w.id === input.workplaceId)) throw new UserFacingError("Workspace not found.");
    const err = validateChecklist(input.title, input.items);
    if (err) throw new UserFacingError(err);
    const c: Checklist = {
      id: newId("chk"),
      orgId: ctx.org.id,
      workplaceId: input.workplaceId,
      title: input.title.trim().slice(0, 80),
      items: input.items.map((i) => i.trim().slice(0, 200)).filter(Boolean),
      createdAt: new Date().toISOString(),
      runs: {},
    };
    await saveChecklist(c);
    return { id: c.id };
  });
}

export async function removeChecklist(input: { checklistId: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    await deleteChecklist(ctx.org.id, input.checklistId);
  });
}
