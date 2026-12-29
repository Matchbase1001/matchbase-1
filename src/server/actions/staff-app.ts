"use server";

/**
 * The employee side of Teams: shift details (where, what to bring, who's working with
 * you), hours against your contract, requests to fix hours, and the calendar link.
 * Plus the employer setting for what staff see at each workplace.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { calendarFeedUrl } from "@/server/calendar-token";
import type { CoworkerVisibility, WorkplaceStaffInfo } from "@/lib/domain/types";
import type { Employee, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { breakTotals } from "@/lib/workforce/break-totals";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { getWorkforceRepo } from "@/server/db";
import { dataMode } from "@/server/db/mode";
import { serviceClient } from "@/server/supabase/clients";
import { commit } from "@/server/demo/store";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";
import { wf } from "@/server/services/workforce";
import { run as runAction, UserFacingError, type ActionResult } from "./result";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

const LIVE = new Set(["proposed", "accepted", "confirmed"]);
/** Above this many people at once, coworkers are grouped by area instead of listed. */
const BIG_TEAM = 12;
const SUPERVISOR = /manager|supervisor|team ?lead|leader|captain|coordinator/i;

async function me() {
  const session = await getSessionUser();
  if (!session) throw new UserFacingError("Sign in required.");
  return session.user;
}

function myEmployments(user: { id: string; candidateId?: string | null }) {
  return (wf().employees ?? []).filter((e) => e.userId === user.id || (!!user.candidateId && e.candidateId === user.candidateId));
}

/** "Mia Choi" → "Mia C." so a big team list doesn't show everyone's full name. */
const shortName = (full: string) => {
  const [first, ...rest] = full.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : (first ?? "Teammate");
};

const overlaps = (a: { startsAt: string; endsAt: string }, b: { startsAt: string; endsAt: string }) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/** One of my shifts: where, what to bring, breaks, and who's working with me (as the workplace allows). */
export async function myShiftDetails(input: { assignmentId: string }) {
  return run(async () => {
    const user = await me();
    const state = wf();
    const mine = myEmployments(user);
    const a = (state.shiftAssignments ?? []).find((x) => x.id === input.assignmentId && mine.some((e) => e.id === x.employeeId));
    if (!a) throw new UserFacingError("Shift not found.");
    const shift = (state.shiftDemands ?? []).find((s) => s.id === a.shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const org = state.organisations.find((o) => o.id === shift.orgId);
    const place = (org?.workplaces ?? []).find((w) => w.id === shift.workplaceId);
    const info: WorkplaceStaffInfo = org?.settings.staffInfo?.[shift.workplaceId] ?? {};
    const mode: CoworkerVisibility = info.coworkers ?? "everyone";
    const employees = new Map((state.employees ?? []).filter((e) => e.orgId === shift.orgId).map((e) => [e.id, e]));
    const shifts = new Map((state.shiftDemands ?? []).filter((s) => s.orgId === shift.orgId && s.workplaceId === shift.workplaceId && s.status === "published").map((s) => [s.id, s]));

    // Everyone working at this workplace while I am, on a published shift.
    const others: { a: ShiftAssignment; s: ShiftDemand; e: Employee }[] = [];
    for (const x of state.shiftAssignments ?? []) {
      if (x.id === a.id || x.employeeId === a.employeeId || !LIVE.has(x.status) || x.status === "proposed") continue;
      const s = shifts.get(x.shiftId);
      const e = employees.get(x.employeeId);
      if (!s || !e || !overlaps(x, a)) continue;
      others.push({ a: x, s, e });
    }
    const myArea = shift.roleTitle || "Team";
    const isLead = (e: Employee, s: ShiftDemand) => SUPERVISOR.test(e.roleTitle ?? "") || SUPERVISOR.test(s.roleTitle);
    const person = (o: (typeof others)[number]) => ({
      name: shortName(o.e.fullName),
      role: o.e.roleTitle || o.s.roleTitle,
      startsAt: o.a.startsAt,
      endsAt: o.a.endsAt,
      lead: isLead(o.e, o.s),
    });
    const byStart = (x: { startsAt: string; name: string }, y: { startsAt: string; name: string }) => x.startsAt.localeCompare(y.startsAt) || x.name.localeCompare(y.name);
    const leads = others.filter((o) => isLead(o.e, o.s)).map(person).sort(byStart);
    const sameArea = others.filter((o) => (o.s.roleTitle || "Team") === myArea && !isLead(o.e, o.s)).map(person).sort(byStart);
    const areas = new Map<string, number>();
    for (const o of others) if ((o.s.roleTitle || "Team") !== myArea && !isLead(o.e, o.s)) areas.set(o.s.roleTitle || "Team", (areas.get(o.s.roleTitle || "Team") ?? 0) + 1);

    let team: {
      mode: CoworkerVisibility;
      total: number;
      grouped: boolean;
      leads: ReturnType<typeof person>[];
      area: string;
      people: ReturnType<typeof person>[];
      otherAreas: { area: string; count: number }[];
    } | null = null;
    if (mode !== "hidden") {
      const grouped = others.length > BIG_TEAM;
      team = {
        mode,
        total: others.length,
        grouped,
        leads: leads.slice(0, 6),
        area: myArea,
        // Small team: everyone in one list. Big team (or "my area only"): my area, plus counts for the rest.
        people: mode === "area" || grouped ? sameArea.slice(0, 40) : others.filter((o) => !isLead(o.e, o.s)).map(person).sort(byStart),
        otherAreas: mode === "area" || !grouped ? [] : [...areas.entries()].map(([area, count]) => ({ area, count })).sort((x, y) => y.count - x.count),
      };
    }

    const breaks = (a.plannedBreaks ?? shift.breaks ?? []).map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt, paid: !!b.paid }));
    const paid = breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt).paidWorkMinutes;
    return {
      assignmentId: a.id,
      status: a.status,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      timezone: shift.timezone,
      area: myArea,
      paidMinutes: paid,
      breaks,
      place: {
        label: place?.label ?? shift.workplaceLabel,
        address: info.address?.trim() || place?.location || "",
        notes: info.notes?.trim() || "",
        latitude: place?.latitude ?? null,
        longitude: place?.longitude ?? null,
      },
      orgName: org?.name ?? "",
      team,
    };
  });
}

/** This week for each of my jobs: rostered and worked hours against my contracted hours. */
export async function myWeek() {
  return run(async () => {
    const user = await me();
    const state = wf();
    return {
      jobs: myEmployments(user)
        .filter((e) => e.status === "active")
        .map((e) => {
          const org = state.organisations.find((o) => o.id === e.orgId);
          const tz = org?.workplaces?.find((w) => e.workplaceIds?.includes(w.id))?.timezone ?? org?.settings.timezone ?? "Australia/Sydney";
          const monday = weekMondayParam(new Date().toISOString(), tz);
          let rostered = 0;
          for (const a of state.shiftAssignments ?? []) {
            if (a.employeeId !== e.id || !LIVE.has(a.status) || a.status === "proposed") continue;
            if (weekMondayParam(a.startsAt, tz) !== monday) continue;
            rostered += breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt).paidWorkMinutes;
          }
          let worked = 0;
          for (const t of state.timesheets ?? []) {
            if (t.employeeId !== e.id || t.status === "returned") continue;
            if (weekMondayParam(t.startsAt, tz) !== monday) continue;
            worked += breakTotals(t.breaks ?? [], t.startsAt, t.endsAt).paidWorkMinutes;
          }
          return {
            employmentId: e.id,
            orgName: org?.name ?? "",
            employmentType: e.employmentTypes[0] ?? null,
            weekStart: monday,
            rosteredMinutes: rostered,
            workedMinutes: worked,
            minWeeklyHours: e.conditions?.contractedMinHoursPerWeek ?? (e.employmentTypes.includes("full_time") ? 38 : null),
            maxWeeklyHours: e.maxWeeklyHours ?? null,
          };
        }),
    };
  });
}

/** My requests to fix hours, newest first. */
export async function myFixRequests() {
  return run(async () => {
    const user = await me();
    const repo = getWorkforceRepo();
    const out = [];
    for (const e of myEmployments(user)) {
      const list = await repo.listAttendanceCorrections(e.orgId, { employeeId: e.id }).catch(() => []);
      const orgName = wf().organisations.find((o) => o.id === e.orgId)?.name ?? "";
      for (const c of list) {
        if (Date.now() - new Date(c.updatedAt).getTime() > 60 * 86_400_000) continue;
        out.push({ id: c.id, employmentId: e.id, orgName, status: c.status, reason: c.reason, proposedStartsAt: c.proposedStartsAt ?? null, proposedEndsAt: c.proposedEndsAt ?? null, timesheetId: c.relatedTimesheetId ?? null, reviewReason: c.reviewReason ?? null, createdAt: c.createdAt });
      }
    }
    return { requests: out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  });
}

// --- What staff see, per workplace (employer setting) ---

const staffInfoInput = z.object({
  workplaceId: z.string().min(1).max(80),
  address: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
  coworkers: z.enum(["everyone", "area", "hidden"]).optional(),
});

export async function staffInfoOverview() {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const org = wf().organisations.find((o) => o.id === ctx.org.id);
    return {
      workplaces: (ctx.org.workplaces ?? []).map((w) => {
        const i = org?.settings.staffInfo?.[w.id] ?? {};
        return { id: w.id, label: w.label, address: i.address ?? "", notes: i.notes ?? "", coworkers: i.coworkers ?? "everyone" };
      }),
      canEdit: ctx.can("roster:edit"),
    };
  });
}

export async function saveStaffInfo(input: z.input<typeof staffInfoInput>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const v = staffInfoInput.parse(input);
    if (!(ctx.org.workplaces ?? []).some((w) => w.id === v.workplaceId)) throw new UserFacingError("Workplace not found.");
    const org = wf().organisations.find((o) => o.id === ctx.org.id);
    if (!org) throw new UserFacingError("Business not found.");
    const prev = org.settings.staffInfo?.[v.workplaceId] ?? {};
    org.settings.staffInfo = {
      ...(org.settings.staffInfo ?? {}),
      [v.workplaceId]: {
        address: v.address ?? prev.address,
        notes: v.notes ?? prev.notes,
        coworkers: v.coworkers ?? prev.coworkers,
        updatedAt: new Date().toISOString(),
      },
    };
    ctx.org.settings.staffInfo = org.settings.staffInfo;
    if (dataMode() === "supabase") {
      // Saved straight away and kept apart from the end-of-request settings save (see live-workspace).
      const sb = serviceClient();
      const { data: row } = await sb.from("organisations").select("settings").eq("id", org.id).maybeSingle();
      const current = (row?.settings ?? {}) as Record<string, unknown>;
      const nextInfo = { ...((current.staffInfo as Record<string, unknown> | undefined) ?? {}), [v.workplaceId]: org.settings.staffInfo[v.workplaceId] };
      const { error } = await sb.from("organisations").update({ settings: { ...current, staffInfo: nextInfo } }).eq("id", org.id);
      if (error) throw new UserFacingError("Couldn't save just now. Try again.");
      org.settings.staffInfo = nextInfo as typeof org.settings.staffInfo;
    }
    commit();
    revalidatePath("/employer/time");
  });
}

// --- Calendar subscription ---

/** A private link the phone's calendar subscribes to. It updates as shifts change. */
export async function myCalendarLink() {
  return run(async () => {
    const user = await me();
    const https = calendarFeedUrl(user.id);
    return { https, webcal: https.replace(/^https?:/, "webcal:") };
  });
}
