import "server-only";
import { z } from "zod";
import {
  applyAutoRoster,
  cancelMyShift,
  listPickupShifts,
  pickUpShift,
  myUpcomingShifts,
  previewAutoRoster,
  publishRosterWeek,
  respondAssignment,
  saveStaffingPlan,
} from "@/server/actions/workforce";
import { myUnavailableDates, saveUnavailableDates } from "@/server/actions/workplace-availability";
import { requireEmployer } from "@/server/auth/session";
import { emptyStaffingPlan } from "@/lib/workforce/auto-roster";
import { parseBody, parseQuery, unwrap } from "../http";
import { route, type ApiContext } from "../router";

/**
 * Rostering for the phone app.
 * Staff: their published shifts, accept or decline, and dates they can't work.
 * Employers: staff needed, build the week, add drafts and publish.
 */

const weekQuery = z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), workplaceId: z.string().min(1).max(80).optional() });

const respondSchema = z.object({ accept: z.boolean() });

const unavailableSchema = z.object({
  employmentId: z.string().min(1).max(80),
  entries: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startMinutes: z.number().int().min(0).max(1440).nullable().optional(),
        endMinutes: z.number().int().min(0).max(1440).nullable().optional(),
        note: z.string().max(120).optional(),
      }),
    )
    .max(200),
});

const planSchema = z.object({ workplaceId: z.string().min(1).max(80).optional(), plan: z.unknown() });

async function staffingPlan(c: ApiContext) {
  const q = parseQuery(c.query, z.object({ workplaceId: z.string().min(1).max(80).optional() }));
  const ctx = await requireEmployer("roster:view");
  const id = q.workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main";
  return {
    workplaceId: id,
    workplaces: (ctx.org.workplaces ?? []).map((w) => ({ id: w.id, label: w.label })),
    plan: ctx.org.settings.staffingPlans?.[id] ?? emptyStaffingPlan(),
    canEdit: ctx.can("roster:edit"),
    canPublish: ctx.can("roster:publish"),
  };
}

export const rosterRoutes = [
  route("GET", "/employee/shifts", async () => unwrap(await myUpcomingShifts())),
  route("POST", "/employee/shifts/:id/respond", async (c) => {
    const body = await parseBody(c.req, respondSchema);
    unwrap(await respondAssignment(c.params.id!, body.accept));
    return { ok: true };
  }),
  route("POST", "/employee/shifts/:id/cancel", async (c) => {
    const body = await parseBody(c.req, z.object({ reason: z.string().max(200).optional() }));
    return unwrap(await cancelMyShift({ assignmentId: c.params.id!, reason: body.reason }));
  }),
  route("GET", "/employee/pickup", async () => unwrap(await listPickupShifts())),
  route("POST", "/employee/pickup/:shiftId", async (c) => {
    const body = await parseBody(c.req, z.object({ employmentId: z.string().min(1).max(80).optional() }));
    return unwrap(await pickUpShift({ shiftId: c.params.shiftId!, employmentId: body.employmentId }));
  }),
  route("GET", "/employee/unavailable", async () => unwrap(await myUnavailableDates())),
  route("PUT", "/employee/unavailable", async (c) => {
    const body = await parseBody(c.req, unavailableSchema);
    return unwrap(await saveUnavailableDates(body));
  }),
  route("GET", "/employer/staffing-plan", staffingPlan),
  route("PUT", "/employer/staffing-plan", async (c) => {
    const body = await parseBody(c.req, planSchema);
    return unwrap(await saveStaffingPlan({ workplaceId: body.workplaceId, plan: body.plan }));
  }),
  route("GET", "/employer/auto-roster", async (c) => {
    const q = parseQuery(c.query, weekQuery);
    return unwrap(await previewAutoRoster({ weekMonday: q.week, workplaceId: q.workplaceId }));
  }),
  route("POST", "/employer/auto-roster", async (c) => {
    const body = await parseBody(c.req, weekQuery);
    return unwrap(await applyAutoRoster({ weekMonday: body.week, workplaceId: body.workplaceId }));
  }),
  route("POST", "/employer/roster/publish-week", async (c) => {
    const body = await parseBody(c.req, weekQuery);
    return unwrap(await publishRosterWeek({ weekMonday: body.week, workplaceId: body.workplaceId }));
  }),
];
