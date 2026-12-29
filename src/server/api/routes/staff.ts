import "server-only";
import { z } from "zod";
import { requestAttendanceCorrection, reviewAttendanceCorrection } from "@/server/actions/attendance";
import { myCalendarLink, myFixRequests, myShiftDetails, myWeek, saveStaffInfo, staffInfoOverview } from "@/server/actions/staff-app";
import { parseBody, unwrap } from "../http";
import { route } from "../router";

const iso = z.string().datetime({ offset: true });

/** The employee side of Teams in the app, and the employer setting for what staff see. */
export const staffRoutes = [
  route("GET", "/employee/shifts/:id/details", async (c) => unwrap(await myShiftDetails({ assignmentId: c.params.id! }))),
  route("GET", "/employee/week", async () => unwrap(await myWeek())),
  route("GET", "/employee/calendar-link", async () => unwrap(await myCalendarLink())),
  route("GET", "/employee/fix-requests", async () => unwrap(await myFixRequests())),
  route("POST", "/employee/fix-requests", async (c) => {
    const body = await parseBody(
      c.req,
      z.object({
        employmentId: z.string().min(1).max(80),
        timesheetId: z.string().min(1).max(80).optional(),
        startsAt: iso.optional(),
        endsAt: iso.optional(),
        reason: z.string().trim().min(3).max(500),
      }),
    );
    if (!body.startsAt && !body.endsAt) return unwrap({ ok: false, error: "Choose the correct start or finish time." } as never);
    return unwrap(
      await requestAttendanceCorrection({
        employmentId: body.employmentId,
        relatedTimesheetId: body.timesheetId,
        proposedStartsAt: body.startsAt,
        proposedEndsAt: body.endsAt,
        reason: body.reason,
      }),
    );
  }),
  route("POST", "/employer/teams/fix-requests/:id/decide", async (c) => {
    const body = await parseBody(c.req, z.object({ approve: z.boolean(), reason: z.string().trim().max(300).optional() }));
    unwrap(await reviewAttendanceCorrection(c.params.id!, body.approve ? "approve" : "reject", body.reason ?? ""));
    return { ok: true };
  }),
  route("GET", "/employer/teams/staff-info", async () => unwrap(await staffInfoOverview())),
  route("POST", "/employer/teams/staff-info", async (c) => {
    const body = await parseBody(
      c.req,
      z.object({
        workplaceId: z.string().min(1).max(80),
        address: z.string().trim().max(200).optional(),
        notes: z.string().trim().max(1000).optional(),
        coworkers: z.enum(["everyone", "area", "hidden"]).optional(),
      }),
    );
    unwrap(await saveStaffInfo(body));
    return { ok: true };
  }),
];
