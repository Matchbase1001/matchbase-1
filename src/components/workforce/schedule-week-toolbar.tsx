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
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Previous week" onClick={() => replace({ week: shiftWeek(weekMonday, -7) })}>
              <ChevronLeft />
            </Button>
            <span className="inline-flex items-center gap-1.5 px-1 text-sm font-medium tabular-nums text-foreground">
              <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
              {formatWeekRange(weekMonday, weekEnd)}
            </span>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Next week" onClick={() => replace({ week: shiftWeek(weekMonday, 7) })}>
              <ChevronRight />
            </Button>
          </div>
          <Button type="button" size="sm" variant={onThisWeek ? "primary" : "secondary"} className="rounded-lg" onClick={() => replace({ week: undefined, date: undefined })}>
            This week
          </Button>
          <Button type="button" size="sm" variant="secondary" className="rounded-lg" onClick={() => replace({ week: shiftWeek(weekMonday, 7) })}>
            Next week
          </Button>
          <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-3 text-sm text-foreground">
            Week
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
          </span>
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
