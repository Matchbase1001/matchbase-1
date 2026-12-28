"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";

function shiftWeek(monday: string, deltaDays: number): string {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function ScheduleWeekToolbar({
  weekMonday,
  workplaces,
  workplaceId,
  gapsOnly,
  roles = [],
  role,
  status,
  q,
  timeZone = "Australia/Sydney",
  newShift,
  copyWeek,
}: {
  weekMonday: string;
  workplaces: { id: string; label: string }[];
  workplaceId?: string;
  gapsOnly: boolean;
  roles?: string[];
  role?: string;
  status?: string;
  q?: string;
  timeZone?: string;
  newShift?: ReactNode;
  copyWeek?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  function replace(next: Record<string, string | undefined>) {
    const params = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(next)) {
      if (!v) params.delete(k);
      else params.set(k, v);
    }
    router.replace(`${pathname}?${params.toString()}`);
  }

  const weekEnd = shiftWeek(weekMonday, 6);
  const range = (sp.get("range") as "day" | "week" | "month" | null) ?? "week";
  const day = sp.get("date") && sp.get("date")! >= weekMonday && sp.get("date")! <= weekEnd ? sp.get("date")! : weekMonday;
  const month = sp.get("month") ?? day.slice(0, 7);
  const mondayOf = (date: string) => {
    const d = new Date(`${date}T12:00:00Z`);
    return shiftWeek(date, -((d.getUTCDay() + 6) % 7));
  };
  const shiftMonth = (m: string, n: number) => {
    const d = new Date(`${m}-01T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 7);
  };
  const step = (n: number) => {
    if (range === "day") {
      const next = shiftWeek(day, n);
      replace({ date: next, week: mondayOf(next) });
    } else if (range === "month") replace({ month: shiftMonth(month, n) });
    else replace({ week: shiftWeek(weekMonday, 7 * n) });
  };
  const rangeLabel =
    range === "day"
      ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      : range === "month"
        ? new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" })
        : formatWeekRange(weekMonday, weekEnd);
  const onThisWeek = weekMonday === weekMondayParam(new Date().toISOString(), timeZone);
  const [query, setQuery] = useState(q ?? "");

  useEffect(() => {
    setQuery(q ?? "");
  }, [q]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = query.trim();
      if (next === (q ?? "")) return;
      replace({ q: next || undefined });
    }, 250);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when local query changes
  }, [query]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-1.5 py-1">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Previous ${range}`} onClick={() => step(-1)}>
              <ChevronLeft />
            </Button>
            <span className="inline-flex items-center gap-1.5 px-1 text-sm font-medium tabular-nums text-foreground">
              <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
              {rangeLabel}
            </span>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Next ${range}`} onClick={() => step(1)}>
              <ChevronRight />
            </Button>
          </div>
          <Button type="button" size="sm" variant={onThisWeek ? "primary" : "secondary"} className="rounded-lg" onClick={() => replace({ week: undefined, date: range === "day" ? new Date().toLocaleDateString("en-CA", { timeZone }) : undefined, month: undefined })}>
            {range === "day" ? "Today" : range === "month" ? "This month" : "This week"}
          </Button>
          {range === "week" ? (
            <Button type="button" size="sm" variant="secondary" className="rounded-lg" onClick={() => replace({ week: shiftWeek(weekMonday, 7) })}>
              Next week
            </Button>
          ) : null}
          <label className="relative inline-flex h-8 items-center">
            <span className="sr-only">Show</span>
            <select
              value={range}
              onChange={(e) => {
                const v = e.target.value as "day" | "week" | "month";
                if (v === "day") replace({ range: "day", date: day, month: undefined });
                else if (v === "month") replace({ range: "month", month: day.slice(0, 7) });
                else replace({ range: undefined, month: undefined });
              }}
              className="h-8 appearance-none rounded-lg border border-border bg-surface pr-8 pl-3 text-sm text-foreground"
            >
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 size-3.5 text-muted-foreground" aria-hidden />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            role="switch"
            aria-checked={gapsOnly}
            onClick={() => replace({ gaps: gapsOnly ? undefined : "1" })}
            className="inline-flex items-center gap-2 text-sm text-foreground"
          >
            Gaps only
            <span className={cn("relative h-5 w-9 rounded-full transition-colors", gapsOnly ? "bg-primary" : "bg-border")}>
              <span className={cn("absolute top-0.5 size-4 rounded-full bg-white transition-transform", gapsOnly ? "translate-x-4" : "translate-x-0.5")} />
            </span>
          </button>
          {newShift}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="sr-only">Workplace</span>
          <select
            className="h-10 rounded-xl border border-border bg-surface px-3 text-sm"
            value={workplaceId ?? ""}
            onChange={(e) => replace({ workplaceId: e.target.value || undefined })}
            aria-label="Filter by workplace"
          >
            <option value="">All workplaces</option>
            {workplaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="sr-only">Role</span>
          <select
            className="h-10 max-w-[12rem] rounded-xl border border-border bg-surface px-3 text-sm"
            value={role ?? ""}
            onChange={(e) => replace({ role: e.target.value || undefined })}
            aria-label="Filter by role"
          >
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="sr-only">Status</span>
          <select
            className="h-10 rounded-xl border border-border bg-surface px-3 text-sm"
            value={status ?? ""}
            onChange={(e) => replace({ status: e.target.value || undefined })}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="proposed">Proposed</option>
            <option value="accepted">Accepted</option>
            <option value="confirmed">Confirmed</option>
            <option value="unfilled">Unfilled</option>
          </select>
        </label>

        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            className="h-10 w-full rounded-xl pl-9"
            placeholder="Search employees..."
            value={query}
            aria-label="Search employees"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {copyWeek}
      </div>
    </div>
  );
}

function formatWeekRange(monday: string, end: string): string {
  const start = new Date(`${monday}T12:00:00Z`);
  const finish = new Date(`${end}T12:00:00Z`);
  const left = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(start);
  const right = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(finish);
  return `${left} – ${right}`;
}
