import "server-only";
import { clockMethodsOverview, saveClockMethod } from "@/server/actions/clock-kiosk";
import { z } from "zod";
import { decideShiftSwap, requestShiftSwap, respondShiftSwap, withdrawShiftSwap } from "@/server/actions/schedule-ops";
import { mySwaps, swapOptions, myWorkSummary, teamsApprovals, teamsOverview, teamsPeople, teamsPerson, teamsSchedule, teamsShiftOptions } from "@/server/actions/teams-app";
import { approveTimesheets, returnTimesheetForFix } from "@/server/actions/time-approval";
import {
  assignInternal,
  confirmAssignment,
  createShift,
  decideLeave,
  declineAcceptedAssignment,
  removeFromShift,
  deleteShift,
  requestLeave,
  setShiftStatus,
  updateTeamMemberCore,
  withdrawLeave,
} from "@/server/actions/workforce";
import { createTeamsWorkspace } from "@/server/actions/workspaces";
import { setOrgWorkplaceGeofence } from "@/server/actions/settings";
import { createWorkspaceInviteLink } from "@/server/actions/workspace-invites";
import { submitWorkplaceAvailability } from "@/server/actions/workplace-availability";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { parseBody, parseQuery, unwrap } from "../http";
import { route } from "../router";

/**
 * Matchbase Teams for the phone app. Reads come from teams-app; every change
 * goes through the same action the website uses, with the same permissions.
 */

const wq = z.object({ workplaceId: z.string().min(1).max(80).optional() });
const versionBody = z.object({ version: z.number().int().min(0) });
/** Minutes after midnight; above 1440 means the next day. An end before the start is read as overnight. */
const minutes = z.number().int().min(0).max(2880);

/** Full link to share, on the same site the app is talking to. */
function absolute(reqUrl: string, path: string) {
  return `${new URL(reqUrl).origin}${path}`;
}

export const teamsRoutes = [
  route("GET", "/employer/teams/overview", async (c) => unwrap(await teamsOverview(parseQuery(c.query, wq)))),
  route("GET", "/employer/teams/schedule", async (c) => unwrap(await teamsSchedule(parseQuery(c.query, wq.extend({ week: z.string().max(10).optional() }))))),
  route("GET", "/employer/teams/clock-method", async () => unwrap(await clockMethodsOverview())),
  route("POST", "/employer/teams/clock-method", async (c) => {
    const body = await parseBody(c.req, z.object({ workplaceId: z.string().min(1).max(80), method: z.enum(["location", "scan_or_location", "scan"]) }));
    unwrap(await saveClockMethod(body));
    return { ok: true };
  }),
  route("GET", "/employer/teams/people", async (c) => unwrap(await teamsPeople(parseQuery(c.query, wq)))),
  route("GET", "/employer/teams/people/:id", async (c) => unwrap(await teamsPerson({ employeeId: c.params.id! }))),
  route("PATCH", "/employer/teams/people/:id", async (c) => {
    const body = await parseBody(
      c.req,
      z.object({
        roleTitle: z.string().trim().max(120).optional(),
        employmentType: z.enum(["full_time", "part_time", "casual"]).optional(),
        minWeeklyHours: z.number().min(0).max(80).nullable().optional(),
        maxWeeklyHours: z.number().min(0).max(80).nullable().optional(),
        hourlyRateCents: z.number().int().min(0).max(100_000).nullable().optional(),
        annualSalaryCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
        mobile: z.string().trim().max(40).optional(),
      }),
    );
    unwrap(await updateTeamMemberCore({ employeeId: c.params.id!, ...body }));
    return { ok: true };
  }),
  route("GET", "/employer/teams/approvals", async (c) => unwrap(await teamsApprovals(parseQuery(c.query, wq)))),
  route("POST", "/employer/teams/assignments/:id/confirm", async (c) => {
    const { version } = await parseBody(c.req, versionBody);
    unwrap(await confirmAssignment(c.params.id!, version));
    return { ok: true };
  }),
  route("POST", "/employer/teams/assignments/:id/remove", async (c) => {
    const { version, replaceWith } = await parseBody(c.req, z.object({ version: z.number().int().optional(), replaceWith: z.string().min(1).max(80).optional() }));
    const { shiftId } = unwrap(await removeFromShift({ assignmentId: c.params.id!, expectedVersion: version }));
    if (replaceWith) unwrap(await assignInternal(shiftId, replaceWith, undefined, true));
    return { ok: true };
  }),
  route("POST", "/employer/teams/assignments/:id/decline", async (c) => {
    const { version } = await parseBody(c.req, versionBody);
    return unwrap(await declineAcceptedAssignment({ assignmentId: c.params.id!, expectedVersion: version }));
  }),
  route("POST", "/employer/teams/leave/:id/decide", async (c) => {
    const { approve } = await parseBody(c.req, z.object({ approve: z.boolean() }));
    unwrap(await decideLeave(c.params.id!, approve));
    return { ok: true };
  }),
  route("POST", "/employer/teams/timesheets/approve", async (c) => unwrap(await approveTimesheets(await parseBody(c.req, z.object({ ids: z.array(z.string().min(1)).min(1).max(1000) }))))),
  route("POST", "/employer/teams/timesheets/:id/return", async (c) => {
    const { reason } = await parseBody(c.req, z.object({ reason: z.string().trim().min(3).max(300) }));
    unwrap(await returnTimesheetForFix({ id: c.params.id!, reason }));
    return { ok: true };
  }),
  route("POST", "/employer/teams/shifts", async (c) => {
    const body = await parseBody(
      c.req,
      z.object({
        workplaceId: z.string().min(1).max(80),
        workplaceLabel: z.string().max(120).default(""),
        roleTitle: z.string().trim().min(1).max(120),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startMinutes: minutes,
        endMinutes: minutes,
        requiredHeadcount: z.number().int().min(1).max(200).default(1),
        employeeId: z.string().min(1).max(80).optional(),
      }),
    );
    return unwrap(await createShift({ ...body, requiredSkills: [] }));
  }),
  route("GET", "/employer/teams/shifts/:id/options", async (c) => unwrap(await teamsShiftOptions({ shiftId: c.params.id! }))),
  route("POST", "/employer/teams/shifts/:id/assign", async (c) => {
    const { employeeId, revision } = await parseBody(c.req, z.object({ employeeId: z.string().min(1).max(80), revision: z.number().int().optional() }));
    return unwrap(await assignInternal(c.params.id!, employeeId, revision, true));
  }),
  route("POST", "/employer/teams/shifts/:id/publish", async (c) => {
    unwrap(await setShiftStatus(c.params.id!, "published"));
    return { ok: true };
  }),
  route("POST", "/employer/teams/shifts/:id/cancel", async (c) => {
    const { draft } = await parseBody(c.req, z.object({ draft: z.boolean().default(false) }));
    unwrap(draft ? await deleteShift(c.params.id!) : await setShiftStatus(c.params.id!, "cancelled"));
    return { ok: true };
  }),
  route("POST", "/employer/teams/workspaces", async (c) => {
    const body = await parseBody(
      c.req,
      z.object({
        label: z.string().trim().min(2).max(80),
        location: z.string().trim().min(2).max(80),
        industry: z.enum(["retail", "hospitality", "restaurants", "other"]),
        timezone: z.string().max(60).default("Australia/Melbourne"),
      }),
    );
    return unwrap(await createTeamsWorkspace(body));
  }),
  route("POST", "/employer/teams/workspaces/:id/clock-area", async (c) => {
    const body = await parseBody(c.req, z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radiusM: z.number().int().min(50).max(5000) }));
    unwrap(await setOrgWorkplaceGeofence({ id: c.params.id!, ...body }));
    return { ok: true };
  }),
  route("POST", "/employer/teams/invite", async (c) => {
    const body = await parseBody(c.req, z.object({ workplaceId: z.string().min(1).max(80), roleTitle: z.string().trim().min(2).max(120).default("Team member") }));
    const res = unwrap(await createWorkspaceInviteLink({ ...body, message: "" }));
    return { ...res, url: absolute(c.req.url, res.path) };
  }),

  // Staff
  route("GET", "/employee/work", async () => unwrap(await myWorkSummary())),
  route("POST", "/employee/leave", async (c) => {
    const body = await parseBody(
      c.req,
      z.object({
        employmentId: z.string().min(1).max(80),
        kind: z.enum(["annual", "sick", "carers", "unpaid", "other"]),
        startsAt: z.string().min(10).max(40),
        endsAt: z.string().min(10).max(40),
        note: z.string().max(500).optional(),
      }),
    );
    return unwrap(await requestLeave(body));
  }),
  route("PUT", "/employee/availability", async (c) => {
    const body = await parseBody(c.req, z.object({ employmentId: z.string().min(1).max(80), availability: z.record(z.string(), z.unknown()) }));
    unwrap(await submitWorkplaceAvailability({ employmentId: body.employmentId, availability: body.availability as unknown as WeeklyAvailability, replace: true }));
    return { ok: true };
  }),
  route("POST", "/employee/leave/:id/withdraw", async (c) => {
    unwrap(await withdrawLeave(c.params.id!));
    return { ok: true };
  }),

  // Shift swaps ----------------------------------------------------------------
  route("GET", "/employee/swaps", async () => unwrap(await mySwaps())),
  route("GET", "/employee/shifts/:id/swap-options", async (c) => unwrap(await swapOptions({ assignmentId: c.params.id! }))),
  route("POST", "/employee/shifts/:id/swap", async (c) => {
    const body = await parseBody(c.req, z.object({ toEmployeeId: z.string().min(1), note: z.string().trim().max(500).optional(), clientRequestId: z.string().max(80).optional() }));
    return unwrap(await requestShiftSwap({ assignmentId: c.params.id!, ...body }));
  }),
  route("POST", "/employee/swaps/:id/respond", async (c) => {
    const { response } = await parseBody(c.req, z.object({ response: z.enum(["accept", "decline"]) }));
    unwrap(await respondShiftSwap(c.params.id!, response));
    return { ok: true };
  }),
  route("POST", "/employee/swaps/:id/withdraw", async (c) => {
    unwrap(await withdrawShiftSwap(c.params.id!));
    return { ok: true };
  }),
  route("POST", "/employer/teams/swaps/:id/decide", async (c) => {
    const { decision } = await parseBody(c.req, z.object({ decision: z.enum(["approve", "reject"]) }));
    unwrap(await decideShiftSwap(c.params.id!, decision));
    return { ok: true };
  }),
];
