"use server";

/**
 * Matchbase Teams for the phone app: one read per screen, built from the same
 * data the website's Teams pages use. Changes go through the website's actions.
 */

import type { Organisation, Workplace } from "@/lib/domain/types";
import type { Employee, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { deriveAttendanceState } from "@/lib/workforce/attendance";
import { breakTotals } from "@/lib/workforce/break-totals";
import { computeCoverage } from "@/lib/workforce/coverage";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { mondayOf, weeksOfHours } from "@/lib/workforce/my-hours";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { getWorkforceRepo } from "@/server/db";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";
import { wf } from "@/server/services/workforce";
import { run as runAction, UserFacingError, type ActionResult } from "./result";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

const LIVE = new Set(["proposed", "accepted", "confirmed"]);
const TYPE_LABEL: Record<string, string> = { full_time: "Full time", part_time: "Part time", casual: "Casual" };

export interface TeamsWorkspace {
  id: string;
  label: string;
  location?: string;
  industry?: string;
  timezone: string;
  /** Where staff may clock in. Null until it's set. */
  clockArea: { latitude: number; longitude: number; radiusM: number } | null;
}

function workspacesOf(org: Organisation): TeamsWorkspace[] {
  return (org.workplaces ?? []).map((w: Workplace) => ({
    id: w.id,
    label: w.label,
    location: w.location,
    industry: w.industry,
    timezone: w.timezone || org.settings.timezone || "Australia/Sydney",
    clockArea: w.latitude != null && w.longitude != null ? { latitude: w.latitude, longitude: w.longitude, radiusM: w.geofenceRadiusM ?? 500 } : null,
  }));
}

function pick(org: Organisation, workplaceId?: string) {
  const list = workspacesOf(org);
  const chosen = list.find((w) => w.id === workplaceId) ?? list[0] ?? null;
  return { list, chosen };
}

const atPlace = (e: Employee, id: string) => e.workplaceIds.length === 0 || e.workplaceIds.includes(id);

function personLine(a: ShiftAssignment, employees: Map<string, Employee>) {
  const e = employees.get(a.employeeId);
  const t = breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt);
  return {
    assignmentId: a.id,
    employeeId: a.employeeId,
    name: e?.fullName ?? "Team member",
    status: a.status,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    version: a.version,
    paidMinutes: t.paidWorkMinutes,
    unpaidBreakMinutes: t.unpaidBreakMinutes,
  };
}

function shiftLine(s: ShiftDemand, byShift: Map<string, ShiftAssignment[]>, employees: Map<string, Employee>) {
  const live = (byShift.get(s.id) ?? []).filter((a) => LIVE.has(a.status));
  const { gaps } = computeCoverage(s, live);
  return {
    shiftId: s.id,
    roleTitle: s.roleTitle,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    status: s.status,
    revision: s.revision,
    headcount: s.requiredHeadcount,
    open: gaps.length ? Math.max(...gaps.map((g) => g.missing)) : 0,
    people: live.map((a) => personLine(a, employees)),
  };
}

function indexes(state: ReturnType<typeof wf>, orgId: string) {
  const employees = new Map((state.employees ?? []).filter((e) => e.orgId === orgId).map((e) => [e.id, e]));
  const byShift = new Map<string, ShiftAssignment[]>();
  for (const a of state.shiftAssignments ?? []) if (a.orgId === orgId) byShift.set(a.shiftId, [...(byShift.get(a.shiftId) ?? []), a]);
  return { employees, byShift };
}

/** Teams home: today's shifts, who is clocked in, gaps this week and what is waiting for approval. */
export async function teamsOverview(input: { workplaceId?: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const { list, chosen } = pick(ctx.org, input.workplaceId);
    const perms = { canEdit: ctx.can("roster:edit"), canPublish: ctx.can("roster:publish"), canApproveTime: ctx.can("timesheets:approve") };
    if (!chosen) return { workspaces: list, workspace: null, ...perms };
    const state = wf();
    const tz = chosen.timezone;
    const today = zonedParts(new Date().toISOString(), tz).date;
    const monday = weekMondayParam(new Date().toISOString(), tz);
    const weekEnd = addDaysToDate(monday, 6);
    const { employees, byShift } = indexes(state, ctx.org.id);
    const shifts = (state.shiftDemands ?? []).filter((s) => s.orgId === ctx.org.id && s.workplaceId === chosen.id && s.status !== "cancelled");
    const localDay = (s: ShiftDemand) => zonedParts(s.startsAt, s.timezone || tz).date;
    const todays = shifts.filter((s) => localDay(s) === today).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const thisWeek = shifts.filter((s) => localDay(s) >= monday && localDay(s) <= weekEnd);

    // Clock state today, for people rostered today.
    const ids = new Set(todays.flatMap((s) => (byShift.get(s.id) ?? []).filter((a) => LIVE.has(a.status)).map((a) => a.employeeId)));
    const events = ids.size ? await getWorkforceRepo().listAttendanceEvents(ctx.org.id) : [];
    const since = Date.now() - 20 * 3_600_000;
    const clock = new Map<string, string>();
    for (const id of ids) clock.set(id, deriveAttendanceState(events.filter((e) => e.employeeId === id && new Date(e.deviceAt).getTime() >= since)));

    const team = [...employees.values()].filter((e) => atPlace(e, chosen.id));
    const pending = approvalsFor(state, ctx.org.id, chosen.id, employees);
    return {
      workspaces: list,
      workspace: chosen,
      today,
      todayShifts: todays.map((s) => {
        const line = shiftLine(s, byShift, employees);
        return { ...line, people: line.people.map((p) => ({ ...p, clock: clock.get(p.employeeId) ?? "not_started" })) };
      }),
      week: {
        monday,
        shifts: thisWeek.length,
        drafts: thisWeek.filter((s) => s.status === "draft").length,
        openShifts: thisWeek.filter((s) => s.status === "published" && shiftLine(s, byShift, employees).open > 0).length,
      },
      people: { active: team.filter((e) => e.status === "active").length, onboarding: team.filter((e) => e.status === "onboarding").length },
      approvals: { shifts: pending.shifts.length, leave: pending.leave.length, timesheets: pending.timesheets.length },
      ...perms,
    };
  });
}

/** The week at one workspace, day by day. */
export async function teamsSchedule(input: { workplaceId?: string; week?: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const { chosen } = pick(ctx.org, input.workplaceId);
    if (!chosen) throw new UserFacingError("Create a workspace first.");
    const tz = chosen.timezone;
    const monday = input.week && /^\d{4}-\d{2}-\d{2}$/.test(input.week) ? weekMondayParam(`${input.week}T12:00:00Z`, tz) : weekMondayParam(new Date().toISOString(), tz);
    const state = wf();
    const { employees, byShift } = indexes(state, ctx.org.id);
    const days = Array.from({ length: 7 }, (_, i) => addDaysToDate(monday, i)).map((date) => ({ date, shifts: [] as ReturnType<typeof shiftLine>[] }));
    for (const s of state.shiftDemands ?? []) {
      if (s.orgId !== ctx.org.id || s.workplaceId !== chosen.id || s.status === "cancelled") continue;
      const d = zonedParts(s.startsAt, s.timezone || tz).date;
      const day = days.find((x) => x.date === d);
      if (day) day.shifts.push(shiftLine(s, byShift, employees));
    }
    for (const d of days) d.shifts.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const all = days.flatMap((d) => d.shifts);
    return {
      workspace: chosen,
      monday,
      timezone: tz,
      days,
      draftCount: all.filter((s) => s.status === "draft").length,
      paidMinutes: all.reduce((t, s) => t + s.people.reduce((u, p) => u + p.paidMinutes, 0), 0),
      canEdit: ctx.can("roster:edit"),
      canPublish: ctx.can("roster:publish"),
    };
  });
}

/** Staff at one workspace with this week's rostered hours. */
export async function teamsPeople(input: { workplaceId?: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const { chosen } = pick(ctx.org, input.workplaceId);
    const state = wf();
    const tz = chosen?.timezone ?? ctx.org.settings.timezone ?? "Australia/Sydney";
    const monday = weekMondayParam(new Date().toISOString(), tz);
    const people = (state.employees ?? [])
      .filter((e) => e.orgId === ctx.org.id && e.status !== "ended" && (!chosen || atPlace(e, chosen.id)))
      .map((e) => {
        let week = 0;
        for (const a of state.shiftAssignments ?? []) {
          if (a.employeeId !== e.id || !LIVE.has(a.status)) continue;
          if (weekMondayParam(a.startsAt, tz) !== monday) continue;
          week += breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt).paidWorkMinutes;
        }
        return {
          id: e.id,
          name: e.fullName,
          roleTitle: e.roleTitle,
          type: e.employmentTypes[0] ?? "casual",
          typeLabel: TYPE_LABEL[e.employmentTypes[0] ?? ""] ?? "Casual",
          status: e.status,
          minWeeklyHours: e.conditions?.contractedMinHoursPerWeek ?? (e.employmentTypes.includes("full_time") ? 38 : null),
          maxWeeklyHours: e.maxWeeklyHours ?? null,
          weekPaidMinutes: week,
          hasLogin: Boolean(e.userId),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { workspace: chosen, people, canEdit: ctx.can("employees:edit") };
  });
}

/** One person: contact, hours, upcoming shifts, availability and blocked dates. */
export async function teamsPerson(input: { employeeId: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const state = wf();
    const e = (state.employees ?? []).find((x) => x.id === input.employeeId && x.orgId === ctx.org.id);
    if (!e) throw new UserFacingError("Team member not found.");
    const tz = ctx.org.settings.timezone || "Australia/Sydney";
    const now = Date.now();
    const upcoming = (state.shiftAssignments ?? [])
      .filter((a) => a.employeeId === e.id && LIVE.has(a.status) && new Date(a.endsAt).getTime() > now)
      .map((a) => {
        const s = state.shiftDemands?.find((x) => x.id === a.shiftId);
        const t = breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt);
        return { assignmentId: a.id, startsAt: a.startsAt, endsAt: a.endsAt, status: a.status, shiftStatus: s?.status ?? "draft", roleTitle: s?.roleTitle ?? e.roleTitle, timezone: s?.timezone ?? tz, paidMinutes: t.paidWorkMinutes };
      })
      .filter((x) => x.shiftStatus !== "cancelled")
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .slice(0, 30);
    const today = zonedParts(new Date().toISOString(), tz).date;
    return {
      id: e.id,
      name: e.fullName,
      email: e.email,
      mobile: e.mobile ?? e.phone ?? null,
      address: e.address ?? null,
      roleTitle: e.roleTitle,
      type: e.employmentTypes[0] ?? "casual",
      status: e.status,
      startDate: e.startDate,
      minWeeklyHours: e.conditions?.contractedMinHoursPerWeek ?? null,
      maxWeeklyHours: e.maxWeeklyHours ?? null,
      hasLogin: Boolean(e.userId),
      fromApplication: Boolean(e.sourceApplicationId),
      availability: e.availability ?? null,
      unavailable: (e.availability?.exceptions ?? [])
        .filter((x) => x.kind === "unavailable" && x.date >= today)
        .map((x) => ({ date: x.date, startMinutes: x.startsAtMinutes ?? null, endMinutes: x.endsAtMinutes ?? null, note: x.note })),
      upcoming,
      canEdit: ctx.can("employees:edit"),
    };
  });
}

function approvalsFor(state: ReturnType<typeof wf>, orgId: string, workplaceId: string, employees: Map<string, Employee>) {
  const shiftsById = new Map((state.shiftDemands ?? []).filter((s) => s.orgId === orgId).map((s) => [s.id, s]));
  const shifts = (state.shiftAssignments ?? [])
    .filter((a) => a.orgId === orgId && a.status === "accepted" && shiftsById.get(a.shiftId)?.workplaceId === workplaceId && shiftsById.get(a.shiftId)?.status !== "cancelled")
    .map((a) => {
      const s = shiftsById.get(a.shiftId)!;
      const tz = s.timezone || "Australia/Sydney";
      const monday = weekMondayParam(a.startsAt, tz);
      let week = 0;
      for (const b of state.shiftAssignments ?? []) {
        if (b.employeeId !== a.employeeId || !LIVE.has(b.status) || weekMondayParam(b.startsAt, tz) !== monday) continue;
        week += breakTotals(b.plannedBreaks ?? [], b.startsAt, b.endsAt).paidWorkMinutes;
      }
      return { ...personLine(a, employees), roleTitle: s.roleTitle, timezone: tz, weekPaidMinutes: week };
    });
  const team = [...employees.values()].filter((e) => atPlace(e, workplaceId));
  const leave = team.flatMap((e) =>
    e.leave.filter((l) => l.status === "pending").map((l) => ({ leaveId: l.id, employeeId: e.id, name: e.fullName, kind: l.kind, startsAt: l.startsAt, endsAt: l.endsAt, note: l.note ?? "", hours: l.hours ?? null })),
  );
  const teamIds = new Set(team.map((e) => e.id));
  const timesheets = (state.timesheets ?? [])
    .filter((t) => t.orgId === orgId && t.status === "submitted" && teamIds.has(t.employeeId))
    .map((t) => {
      const span = Math.max(0, Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60_000));
      const unpaid = t.unpaidBreakMinutes ?? breakTotals(t.breaks ?? [], t.startsAt, t.endsAt).unpaidBreakMinutes;
      return { timesheetId: t.id, employeeId: t.employeeId, name: employees.get(t.employeeId)?.fullName ?? "Team member", startsAt: t.startsAt, endsAt: t.endsAt, timezone: t.timezone, paidMinutes: span - unpaid, source: t.source ?? "manual" };
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { shifts, leave, timesheets };
}

/** What is waiting for the employer at one workspace. */
export async function teamsApprovals(input: { workplaceId?: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const { chosen } = pick(ctx.org, input.workplaceId);
    if (!chosen) return { workspace: null, shifts: [], leave: [], timesheets: [], canEdit: false, canApproveTime: false };
    const state = wf();
    const { employees } = indexes(state, ctx.org.id);
    const { shiftRulesOf } = await import("@/lib/workforce/auto-roster");
    const rules = shiftRulesOf(ctx.org.settings.staffingPlans?.[chosen.id]);
    return {
      workspace: chosen,
      approvalHours: rules.weeklyApprovalHours,
      ...approvalsFor(state, ctx.org.id, chosen.id, employees),
      canEdit: ctx.can("roster:edit"),
      canApproveTime: ctx.can("timesheets:approve"),
    };
  });
}

/* ───────────── Staff ───────────── */

/** For staff: their workplaces, time off requests and recent timesheets. */
export async function myWorkSummary() {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const mine = (state.employees ?? []).filter(
      (e) => (e.userId === session.user.id || (session.user.candidateId && e.candidateId === session.user.candidateId)) && e.status !== "ended" && e.status !== "inactive",
    );
    const cutoff = Date.now() - 8 * 7 * 86_400_000;
    return {
      employments: mine.map((e) => {
        const org = state.organisations.find((o) => o.id === e.orgId);
        const place = org?.workplaces?.find((w) => e.workplaceIds.includes(w.id));
        const tz = place?.timezone || org?.settings.timezone || "Australia/Melbourne";
        const shifts = new Map((state.shiftDemands ?? []).filter((s) => s.orgId === e.orgId).map((s) => [s.id, s]));
        const mineAssigned = (state.shiftAssignments ?? []).filter((a) => a.employeeId === e.id);
        const shiftHours = (statuses: string[]) =>
          mineAssigned
            .filter((a) => statuses.includes(a.status))
            .map((a) => shifts.get(a.shiftId))
            .filter((s): s is ShiftDemand => !!s && s.status !== "cancelled" && s.status !== "draft")
            .map((s) => ({ startsAt: s.startsAt, paidMinutes: breakTotals(s.breaks ?? [], s.startsAt, s.endsAt).paidWorkMinutes }));
        const worked = (state.timesheets ?? [])
          .filter((t) => t.employeeId === e.id && (t.status === "approved" || t.status === "submitted"))
          .map((t) => {
            const span = Math.max(0, Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60_000));
            return { startsAt: t.startsAt, paidMinutes: span - (t.unpaidBreakMinutes ?? breakTotals(t.breaks ?? [], t.startsAt, t.endsAt).unpaidBreakMinutes) };
          });
        const thisWeek = mondayOf(zonedParts(new Date(), tz).date);
        return {
          timeZone: tz,
          /** Last week, this week and the next two: rostered against worked, per day. */
          hours: weeksOfHours({ timeZone: tz, firstWeek: addDaysToDate(thisWeek, -7), weeks: 4, planned: shiftHours(["accepted", "confirmed"]), waiting: shiftHours(["proposed"]), worked }),
          thisWeek,
          employmentId: e.id,
          orgName: org?.name ?? "Employer",
          workplaceLabel: place?.label ?? org?.name ?? "",
          roleTitle: e.roleTitle,
          status: e.status,
          availability: e.availability ?? null,
          leave: e.leave
            .filter((l) => l.status !== "withdrawn" && new Date(l.endsAt).getTime() > cutoff)
            .map((l) => ({ leaveId: l.id, kind: l.kind, startsAt: l.startsAt, endsAt: l.endsAt, status: l.status, note: l.note ?? "", decisionReason: l.decisionReason ?? "" }))
            .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
          timesheets: (state.timesheets ?? [])
            .filter((t) => t.employeeId === e.id && new Date(t.startsAt).getTime() > cutoff)
            .map((t) => {
              const span = Math.max(0, Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60_000));
              const unpaid = t.unpaidBreakMinutes ?? breakTotals(t.breaks ?? [], t.startsAt, t.endsAt).unpaidBreakMinutes;
              return { timesheetId: t.id, startsAt: t.startsAt, endsAt: t.endsAt, timezone: t.timezone, status: t.status, paidMinutes: span - unpaid, returnReason: t.returnReason ?? "" };
            })
            .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
        };
      }),
    };
  });
}

/** Who could fill a shift, best first, with the reason when someone can't. */
export async function teamsShiftOptions(input: { shiftId: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const state = wf();
    const shift = (state.shiftDemands ?? []).find((s) => s.id === input.shiftId && s.orgId === ctx.org.id);
    if (!shift) throw new UserFacingError("Shift not found.");
    const { internalOptions } = await import("@/server/services/workforce");
    const onShift = new Set((state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && LIVE.has(a.status)).map((a) => a.employeeId));
    const rank = (status: string) => (status === "eligible_full" ? 0 : status === "eligible_partial" ? 1 : status === "needs_confirmation" || status === "unverified" ? 2 : 3);
    const options = internalOptions(state, shift)
      .filter((o) => !onShift.has(o.employeeId))
      .map((o) => ({ employeeId: o.employeeId, name: o.name, status: o.status, reason: o.reasons[0] ?? "", fatal: rank(o.status) === 3 }))
      .sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
    return { shiftId: shift.id, revision: shift.revision, options };
  });
}
