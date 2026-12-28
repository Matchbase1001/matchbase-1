import Link from "next/link";
import type { StaffingPlan } from "@/lib/domain/types";
import type { ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { rosterGaps } from "@/lib/workforce/roster-gaps";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { cn } from "@/lib/utils";

const LIVE = new Set(["proposed", "accepted", "confirmed"]);

/**
 * The roster for a month: one square per date with how many employees work, how many
 * shifts are drafts, and anything still missing against Staff needed. Click a date to
 * open that day.
 */
export function MonthRosterGrid({
  month,
  timeZone,
  workplaceId,
  plan,
  shifts,
  assignments,
}: {
  month: string;
  timeZone: string;
  workplaceId: string;
  plan: StaffingPlan | undefined;
  shifts: readonly ShiftDemand[];
  assignments: readonly ShiftAssignment[];
}) {
  const first = `${month}-01`;
  const firstDate = new Date(`${first}T12:00:00Z`);
  const lead = (firstDate.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth() + 1, 0)).getUTCDate();
  const firstMonday = addDaysToDate(first, -lead);
  const weeks = Math.ceil((lead + days) / 7);

  // What's missing, week by week across the month.
  const cover = new Map<string, ReturnType<typeof rosterGaps>[number]>();
  for (let w = 0; w < weeks; w++) {
    for (const d of rosterGaps({ plan, weekMonday: addDaysToDate(firstMonday, w * 7), timeZone, workplaceId, shifts, assignments })) cover.set(d.date, d);
  }
  const here = shifts.filter((s) => s.workplaceId === workplaceId && s.status !== "cancelled");
  const liveBy = new Map<string, ShiftAssignment[]>();
  for (const a of assignments) if (LIVE.has(a.status)) liveBy.set(a.shiftId, [...(liveBy.get(a.shiftId) ?? []), a]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone });

  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDaysToDate(firstMonday, i));
  return (
    <div className="overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card">
      <div className="grid grid-cols-7 border-b border-border text-center text-xs font-medium text-muted-foreground">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="py-2.5">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((date) => {
          const inMonth = date.startsWith(month);
          const todays = here.filter((s) => zonedParts(s.startsAt, s.timezone || timeZone).date === date);
          const people = new Set(todays.flatMap((s) => (liveBy.get(s.id) ?? []).map((a) => a.employeeId)));
          const drafts = todays.filter((s) => s.status === "draft").length;
          const c = cover.get(date);
          const missing = (c?.gaps.length ?? 0) + (c?.openShifts.length ?? 0);
          const monday = addDaysToDate(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
          return (
            <Link
              key={date}
              href={`/employer/roster?range=day&date=${date}&week=${monday}`}
              aria-label={`${date}: ${people.size} employees${drafts ? `, ${drafts} draft shifts` : ""}${missing ? ", something still missing" : ""}`}
              className={cn(
                "min-h-28 border-r border-b border-border p-2 text-left transition-colors hover:bg-surface-subtle [&:nth-child(7n)]:border-r-0",
                !inMonth && "bg-surface-subtle/40 text-muted-foreground/60",
              )}
            >
              <span className={cn("inline-flex size-7 items-center justify-center rounded-full text-sm font-semibold", date === today && "bg-primary text-primary-foreground")}>
                {Number(date.slice(8))}
              </span>
              {inMonth ? (
                <span className="mt-1 block space-y-1 text-xs">
                  {people.size ? <span className="block font-semibold text-primary">{people.size} working</span> : null}
                  {drafts ? <span className="block text-muted-foreground">{drafts} draft{drafts === 1 ? "" : "s"}</span> : null}
                  {c?.planned ? (
                    missing ? (
                      <span className="block rounded-md bg-warning-bg px-1.5 py-0.5 font-medium text-warning-fg">
                        {c.gaps.length ? `${c.gaps.length} gap${c.gaps.length === 1 ? "" : "s"}` : ""}
                        {c.gaps.length && c.openShifts.length ? " · " : ""}
                        {c.openShifts.length ? `${c.openShifts.reduce((t, o) => t + o.open, 0)} open` : ""}
                      </span>
                    ) : (
                      <span className="block font-medium text-positive-fg">✓ Covered</span>
                    )
                  ) : null}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
