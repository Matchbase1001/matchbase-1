import "server-only";
import { zonedParts } from "@/lib/workforce/intervals";
import { lateArrivals, shiftTimes, type RosteredShift } from "@/lib/workforce/shift-alerts";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { emitNotification, emitOrgMemberNotifications } from "@/server/services/notifications";
import { serviceClient } from "@/server/supabase/clients";

/**
 * Shift reminders and late alerts.
 * - Morning: each person working today gets "You work today 10am – 6pm at …".
 * - Late: 10 minutes into a shift with no clock-in, managers are told and the
 *   person gets a nudge. Checked whenever the team uses Matchbase (at most every
 *   5 minutes per business), so during a busy event it's effectively continuous.
 * Every message has a fixed key, so nobody is told twice.
 */

async function repoFor() {
  if (dataMode() === "demo") return getWorkforceRepo();
  const { createSupabaseWorkforceRepo } = await import("@/server/db/supabase-workforce-repo");
  return createSupabaseWorkforceRepo({ useServiceRole: true });
}

const LIVE = new Set(["accepted", "confirmed"]);

async function rosteredBetween(orgId: string, fromIso: string, toIso: string) {
  const repo = await repoFor();
  // The lookup takes whole UTC days; trim to the exact window afterwards.
  const shifts = (await repo.listShiftDemands(orgId, { from: fromIso.slice(0, 10), to: toIso.slice(0, 10) })).filter(
    (s) => s.status === "published" && s.startsAt >= fromIso && s.startsAt <= toIso,
  );
  if (!shifts.length) return { shifts, assignments: [] as Awaited<ReturnType<typeof repo.listShiftAssignments>>, employees: [] as Awaited<ReturnType<typeof repo.listEmployees>>, repo };
  const ids = new Set(shifts.map((s) => s.id));
  const [assignments, employees] = await Promise.all([repo.listShiftAssignments(orgId), repo.listEmployees(orgId)]);
  return { shifts, assignments: assignments.filter((a) => ids.has(a.shiftId) && LIVE.has(a.status)), employees, repo };
}

const lastCheck = new Map<string, number>();

/** Throttled late check for one business; safe to call often. */
export async function checkLateArrivals(orgId: string, nowMs = Date.now()): Promise<number> {
  const prev = lastCheck.get(orgId) ?? 0;
  if (nowMs - prev < 5 * 60_000) return 0;
  lastCheck.set(orgId, nowMs);
  const from = new Date(nowMs - 14 * 3_600_000).toISOString();
  const to = new Date(nowMs + 60_000).toISOString();
  const { shifts, assignments, employees, repo } = await rosteredBetween(orgId, from, to);
  if (!assignments.length) return 0;
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const rostered: RosteredShift[] = assignments.map((a) => ({ assignmentId: a.id, employeeId: a.employeeId, startsAt: a.startsAt, endsAt: a.endsAt }));
  const candidates = [...new Set(rostered.filter((r) => new Date(r.startsAt).getTime() <= nowMs).map((r) => r.employeeId))];
  const events = (await Promise.all(candidates.map((id) => repo.listAttendanceEvents(orgId, { employeeId: id })))).flat();
  const late = lateArrivals(rostered, events, nowMs);
  for (const l of late) {
    const e = employees.find((x) => x.id === l.employeeId);
    const s = shiftById.get(assignments.find((a) => a.id === l.assignmentId)!.shiftId);
    const tz = s?.timezone || "Australia/Melbourne";
    const when = shiftTimes(l.startsAt, l.endsAt, tz);
    await emitOrgMemberNotifications({
      orgId,
      requirePermission: "roster:view",
      entry: {
        kind: "shift",
        section: "workplace",
        title: `${e?.fullName ?? "Someone"} hasn't clocked in`,
        body: `${when} at ${s?.workplaceLabel ?? "work"} · ${l.minutesLate} min since the start`,
        href: `/employer/roster?shiftId=${s?.id ?? ""}`,
        actionRequired: true,
        idempotencyKey: `late:${l.assignmentId}`,
      },
    }).catch(() => 0);
    if (e?.userId)
      await emitNotification({
        userId: e.userId,
        orgId,
        kind: "shift",
        section: "workplace",
        title: "Your shift has started",
        body: `${when} at ${s?.workplaceLabel ?? "work"}. Clock in when you arrive, or message your manager if you're running late.`,
        href: "/candidate/employee?view=time",
        idempotencyKey: `late-staff:${l.assignmentId}`,
      }).catch(() => undefined);
  }
  return late.length;
}

/** Morning summary for everyone working today (run once a day). */
export async function sendMorningShiftReminders(nowMs = Date.now()): Promise<number> {
  const orgIds =
    dataMode() === "demo"
      ? ((await import("@/server/demo/store")).db().organisations.map((o) => o.id))
      : ((await serviceClient().from("organisations").select("id")).data ?? []).map((r) => String(r.id));
  let sent = 0;
  for (const orgId of orgIds) {
    const from = new Date(nowMs - 3_600_000).toISOString();
    const to = new Date(nowMs + 30 * 3_600_000).toISOString();
    const { shifts, assignments, employees } = await rosteredBetween(orgId, from, to).catch(() => ({ shifts: [], assignments: [], employees: [] }));
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    for (const a of assignments) {
      const s = shiftById.get(a.shiftId);
      const tz = s?.timezone || "Australia/Melbourne";
      const today = zonedParts(new Date(nowMs), tz).date;
      if (zonedParts(a.startsAt, tz).date !== today || new Date(a.startsAt).getTime() < nowMs) continue;
      const e = employees.find((x) => x.id === a.employeeId);
      if (!e?.userId) continue;
      await emitNotification({
        userId: e.userId,
        orgId,
        kind: "shift",
        section: "workplace",
        title: "You're working today",
        body: `${shiftTimes(a.startsAt, a.endsAt, tz)} at ${s?.workplaceLabel ?? "work"}${s?.roleTitle ? ` · ${s.roleTitle}` : ""}`,
        href: "/candidate/employee?view=schedule",
        idempotencyKey: `shift-today:${a.id}:${today}`,
      })
        .then(() => sent++)
        .catch(() => undefined);
    }
  }
  return sent;
}
