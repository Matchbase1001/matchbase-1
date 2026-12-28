import "server-only";
import { z } from "zod";
import { deriveAttendanceState } from "@/lib/workforce/attendance";
import { fencesForEmployee } from "@/lib/workforce/geofence";
import { clockMethodFor, type ClockMethod } from "@/lib/workforce/clock-kiosk";
import { recordAttendanceEvent } from "@/server/actions/attendance";
import { getSessionUser } from "@/server/auth/session";
import { getWorkforceRepo } from "@/server/db";
import { listEmploymentsForUser, loadOrganisationBrief } from "@/server/queries/workplace";
import { AuthenticationError, parseBody, unwrap } from "../http";
import { route, type ApiContext } from "../router";

/**
 * Clock in / out for people employed through Matchbase (the phone app).
 * Clock in and clock out are only accepted inside the workplace's clock-in
 * area; the app sends the phone's position with each punch.
 */

export interface ClockEmployment {
  employmentId: string;
  orgId: string;
  orgName: string;
  roleTitle: string;
  state: string;
  /** Time of the last punch, ISO. */
  lastPunchAt: string | null;
  lastPunchKind: string | null;
  /** Where clocking is allowed. Empty when the workplace has no clock-in area. */
  areas: { workplaceId: string; label: string; latitude: number; longitude: number; radiusM: number }[];
  /** "scan" = must scan the workplace tablet; "scan_or_location" = may; "location" = GPS only. */
  clockMethod: ClockMethod;
}

async function status(): Promise<{ employments: ClockEmployment[] }> {
  const session = await getSessionUser();
  if (!session) throw new AuthenticationError("Sign in again.");
  const employments = (await listEmploymentsForUser(session.user.id)).filter((e) => e.status !== "ended" && e.status !== "inactive");
  const repo = getWorkforceRepo();
  const out: ClockEmployment[] = [];
  for (const e of employments) {
    const [org, events] = await Promise.all([loadOrganisationBrief(e.orgId), repo.listAttendanceEvents(e.orgId, { employeeId: e.id })]);
    const last = [...events].sort((a, b) => b.deviceAt.localeCompare(a.deviceAt))[0];
    out.push({
      employmentId: e.id,
      orgId: e.orgId,
      orgName: org?.name ?? "Employer",
      roleTitle: e.roleTitle,
      state: deriveAttendanceState(events),
      lastPunchAt: last?.deviceAt ?? null,
      lastPunchKind: last?.kind ?? null,
      areas: fencesForEmployee(org?.workplaces ?? [], e.workplaceIds ?? []).map((f) => ({
        workplaceId: f.workplaceId,
        label: f.label,
        latitude: f.latitude,
        longitude: f.longitude,
        radiusM: f.radiusM,
      })),
      clockMethod: clockMethodFor(org?.settings.clockKiosk, e.workplaceIds ?? []),
    });
  }
  return { employments: out };
}

const punchSchema = z.object({
  employmentId: z.string().min(1),
  kind: z.enum(["clock_in", "clock_out", "break_start", "break_end"]),
  clientOpId: z.string().min(8).max(80),
  deviceAt: z.string().min(10),
  breakPaid: z.boolean().optional(),
  location: z.object({ latitude: z.number(), longitude: z.number(), accuracyM: z.number().min(0) }).optional(),
  locationError: z.string().max(80).optional(),
  kioskCode: z.string().min(10).max(400).optional(),
});

async function punch(c: ApiContext) {
  const body = await parseBody(c.req, punchSchema);
  const res = unwrap(await recordAttendanceEvent(body));
  return { ...res, ...(await status()) };
}

export const employeeRoutes = [route("GET", "/employee/clock", () => status()), route("POST", "/employee/clock", punch)];
