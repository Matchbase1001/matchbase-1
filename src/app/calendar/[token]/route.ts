import { NextResponse } from "next/server";
import { getJobsWorkforceRepo } from "@/server/db";
import { listEmploymentsForUser, loadOrganisationBrief } from "@/server/queries/workplace";
import { userFromCalendarToken } from "@/server/calendar-token";

export const dynamic = "force-dynamic";

const LIVE = new Set(["accepted", "confirmed"]);

/** iCalendar text: escape commas, semicolons, backslashes and new lines. */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Lines over 75 bytes are folded, as the format requires. */
const fold = (line: string) => (line.length <= 74 ? line : line.match(/.{1,74}/g)!.join("\r\n "));

/**
 * A staff member's confirmed shifts as a calendar feed. Phones subscribe to it once
 * (webcal://…), then pick up new, moved and cancelled shifts by themselves. The link
 * is private: anyone with it sees the shifts, so it carries a signature, not a session.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const userId = userFromCalendarToken(token);
  if (!userId) return new NextResponse("Not found", { status: 404 });
  const repo = getJobsWorkforceRepo();
  const jobs = (await listEmploymentsForUser(userId).catch(() => [])).filter((e) => e.status === "active" || e.status === "onboarding");
  const from = Date.now() - 14 * 86_400_000;
  const to = Date.now() + 120 * 86_400_000;
  const events: string[] = [];
  for (const e of jobs) {
    const [org, assignments, shifts] = await Promise.all([
      loadOrganisationBrief(e.orgId).catch(() => null),
      repo.listShiftAssignments(e.orgId, { employeeId: e.id }).catch(() => []),
      repo.listShiftDemands(e.orgId, { from: new Date(from).toISOString(), to: new Date(to).toISOString() }).catch(() => []),
    ]);
    const byId = new Map(shifts.map((s) => [s.id, s]));
    for (const a of assignments) {
      const s = byId.get(a.shiftId);
      if (!s || s.status !== "published" || !LIVE.has(a.status)) continue;
      const t = new Date(a.startsAt).getTime();
      if (t < from || t > to) continue;
      const place = org?.workplaces?.find((w) => w.id === s.workplaceId);
      const info = org?.settings.staffInfo?.[s.workplaceId];
      const where = [place?.label ?? s.workplaceLabel, info?.address || place?.location].filter(Boolean).join(", ");
      const notes = [s.roleTitle ? `Area: ${s.roleTitle}` : "", info?.notes ?? "", "Open the Matchbase app for details and to clock in."].filter(Boolean).join("\n");
      events.push(
        [
          "BEGIN:VEVENT",
          `UID:${a.id}@matchbase.com.au`,
          `DTSTAMP:${stamp(new Date().toISOString())}`,
          `DTSTART:${stamp(a.startsAt)}`,
          `DTEND:${stamp(a.endsAt)}`,
          fold(`SUMMARY:${esc(`${s.roleTitle || "Shift"} · ${org?.name ?? "Work"}`)}`),
          fold(`LOCATION:${esc(where)}`),
          fold(`DESCRIPTION:${esc(notes)}`),
          "BEGIN:VALARM",
          "TRIGGER:-PT60M",
          "ACTION:DISPLAY",
          "DESCRIPTION:Shift in 1 hour",
          "END:VALARM",
          "END:VEVENT",
        ].join("\r\n"),
      );
    }
  }
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Matchbase//Shifts//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Matchbase shifts", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", ...events, "END:VCALENDAR", ""].join("\r\n");
  return new NextResponse(body, { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=600", "content-disposition": 'inline; filename="matchbase-shifts.ics"' } });
}
