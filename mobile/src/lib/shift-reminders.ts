/**
 * Reminders the phone shows by itself, with no server needed:
 * "Shift starts in 1 hour" before each confirmed shift, and "Still clocked in?"
 * half an hour after a shift ends while you're still on the clock.
 * They're rebuilt from the latest shifts whenever the app opens or the shifts change.
 */
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { Platform } from "react-native";
import { getItem, setItem } from "@/auth/storage";
import type { ClockEmployment } from "@/api/clock";
import type { MyShift } from "@/api/roster";
import { t } from "@/lib/i18n";

const PREFIX = "mb-shift-";
const OFF_KEY = "matchbase.shift-reminders-off";
const BEFORE_MIN = 60;
const AFTER_END_MIN = 30;
/** iPhone keeps at most 64 waiting reminders for an app; stay well below. */
const MAX = 30;

export async function remindersOn(): Promise<boolean> {
  return (await getItem(OFF_KEY).catch(() => null)) !== "1";
}
export async function setRemindersOn(on: boolean): Promise<void> {
  await setItem(OFF_KEY, on ? "0" : "1");
  if (!on) await clearReminders();
}

async function clearReminders() {
  const waiting = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(waiting.filter((n) => n.identifier.startsWith(PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => undefined)));
}

const hm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz });

/** Work out the reminders that should be waiting right now. Exported for tests. */
export function plannedReminders(shifts: MyShift[], clock: ClockEmployment[], now = Date.now()) {
  const out: { id: string; at: number; title: string; body: string; href: string }[] = [];
  for (const s of shifts) {
    if (s.status !== "confirmed" && s.status !== "accepted") continue;
    const at = new Date(s.startsAt).getTime() - BEFORE_MIN * 60_000;
    if (at <= now) continue;
    out.push({
      id: `${PREFIX}start-${s.assignmentId}`,
      at,
      title: t("Shift starts in 1 hour"),
      body: `${hm(s.startsAt, s.timezone)} – ${hm(s.endsAt, s.timezone)} · ${s.workplaceLabel}${s.roleTitle ? ` · ${s.roleTitle}` : ""}`,
      href: `/work/schedule/shift/${s.assignmentId}`,
    });
  }
  out.sort((a, b) => a.at - b.at);
  const starts = out.slice(0, MAX);
  // On the clock: nudge after the shift you're on should have ended.
  for (const e of clock) {
    if (e.state !== "clocked_in" && e.state !== "on_break") continue;
    const since = e.lastPunchAt ? new Date(e.lastPunchAt).getTime() : now;
    const current = shifts
      .filter((s) => s.employmentId === e.employmentId && new Date(s.endsAt).getTime() > since - 2 * 3_600_000)
      .sort((a, b) => a.endsAt.localeCompare(b.endsAt))[0];
    const end = current ? new Date(current.endsAt).getTime() : since + 10 * 3_600_000;
    const at = Math.max(now + 60_000, end + AFTER_END_MIN * 60_000);
    starts.push({
      id: `${PREFIX}still-${e.employmentId}`,
      at,
      title: t("Still clocked in?"),
      body: current
        ? t("Your shift at {place} ended at {time}. Clock out now, or fix the time in Hours if you forgot.", { place: current.workplaceLabel, time: hm(current.endsAt, current.timezone) })
        : t("You've been clocked in at {place} for a long time. Clock out if you've finished.", { place: e.orgName }),
      href: "/clock",
    });
  }
  return starts;
}

async function sync(shifts: MyShift[], clock: ClockEmployment[]) {
  if (Platform.OS === "web" || !(await remindersOn())) return;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted) return;
  const want = plannedReminders(shifts, clock);
  const waiting = (await Notifications.getAllScheduledNotificationsAsync().catch(() => [])).filter((n) => n.identifier.startsWith(PREFIX));
  const wantIds = new Set(want.map((w) => w.id));
  await Promise.all(waiting.filter((n) => !wantIds.has(n.identifier)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => undefined)));
  for (const w of want) {
    // Scheduling with the same id replaces the old one, so moved shifts get the new time.
    await Notifications.scheduleNotificationAsync({
      identifier: w.id,
      content: { title: w.title, body: w.body, data: { href: w.href }, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(w.at) },
    }).catch(() => undefined);
  }
}

/** Keep the phone's reminders in step with the latest shifts and clock state. */
export function useShiftReminders(shifts: MyShift[] | undefined, clock: ClockEmployment[] | undefined) {
  const key = JSON.stringify([
    (shifts ?? []).map((s) => [s.assignmentId, s.startsAt, s.endsAt, s.status]),
    (clock ?? []).map((e) => [e.employmentId, e.state, e.lastPunchAt]),
  ]);
  useEffect(() => {
    if (!shifts || !clock) return;
    sync(shifts, clock).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
