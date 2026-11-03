"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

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
}: {
  weekMonday: string;
  workplaces: { id: string; label: string }[];
  workplaceId?: string;
  gapsOnly: boolean;
  roles?: string[];
  role?: string;
  status?: string;
  q?: string;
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
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => replace({ week: shiftWeek(weekMonday, -7) })}>
            Previous
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => replace({ week: undefined, date: undefined })}>
            This week
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => replace({ week: shiftWeek(weekMonday, 7) })}>
            Next
          </Button>
          <p className="text-sm font-medium tabular-nums text-foreground">
            {weekMonday} – {weekEnd}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={gapsOnly ? "primary" : "secondary"}
            className={cn(gapsOnly && "shadow-xs")}
            onClick={() => replace({ gaps: gapsOnly ? undefined : "1" })}
          >
            Gaps only
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/employer/payroll/timesheets">Timesheets</Link>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="sr-only">Workplace</span>
          <select
            className="h-8 rounded-md border border-border bg-surface px-2 text-sm"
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
            className="h-8 max-w-[10rem] rounded-md border border-border bg-surface px-2 text-sm"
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
            className="h-8 rounded-md border border-border bg-surface px-2 text-sm"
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

        <Input
          className="h-8 w-full max-w-xs sm:w-48"
          placeholder="Search employees"
          value={query}
          aria-label="Search employees"
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
    </div>
  );
}
