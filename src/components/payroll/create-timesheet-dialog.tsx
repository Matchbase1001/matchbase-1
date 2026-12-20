"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, UserRound, X } from "lucide-react";
import { weekMondayDate, weekDates } from "@/lib/payroll/timesheet-week";
import { cn } from "@/lib/utils";

type Emp = { id: string; name: string };

function fmtWeekEnding(monday: string): string {
  const sunday = weekDates(monday)[6]!;
  const d = new Date(`${sunday}T12:00:00`);
  return `Week ending ${d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`;
}

function recentMondays(timeZone: string, count = 8): string[] {
  const thisMonday = weekMondayDate(new Date().toISOString(), timeZone);
  const base = new Date(`${thisMonday}T12:00:00.000Z`);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() - i * 7);
    return d.toISOString().slice(0, 10);
  });
}

/** Xero “Create timesheet” → modal: pick employee, then pay period, then open week grid. */
export function CreateTimesheetButton({
  employees,
  timeZone = "Australia/Sydney",
}: {
  employees: Emp[];
  timeZone?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [week, setWeek] = useState(recentMondays(timeZone)[0] ?? "");

  const selected = employees.find((e) => e.id === employeeId);
  const weeks = useMemo(() => recentMondays(timeZone), [timeZone]);
  const filtered = employees
    .filter((e) => !query.trim() || e.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const initials = selected
    ? selected.name
        .split(/\s+/)
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "";

  function close() {
    setOpen(false);
    setQuery("");
    setListOpen(false);
    setEmployeeId(null);
  }

  function create() {
    if (!employeeId || !week) return;
    close();
    router.push(`/employer/payroll/timesheets/${employeeId}?week=${week}`);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 items-center rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white hover:bg-[#0747a6] dark:bg-primary dark:text-black dark:hover:bg-primary-hover"
      >
        Create timesheet
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal aria-labelledby="create-ts-title">
          <div className="w-full max-w-md rounded-lg bg-white shadow-xl dark:bg-surface">
            <div className="flex items-center justify-between border-b border-[#dfe1e6] px-5 py-4 dark:border-border">
              <h2 id="create-ts-title" className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">
                Create a new timesheet
              </h2>
              <button type="button" onClick={close} className="rounded p-1 text-[#6b7785] hover:bg-[#f4f5f7]" aria-label="Close">
                <X className="size-5" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              <div>
                <p className="mb-1.5 text-[13px] font-medium text-[#172b4d] dark:text-foreground">Select an employee</p>
                {selected ? (
                  <div className="flex h-11 items-center gap-2 rounded-md border border-[#dfe1e6] px-3 dark:border-border">
                    <span className="flex size-7 items-center justify-center rounded-full bg-[#00875a] text-[11px] font-semibold text-white">
                      {initials}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[14px] text-[#172b4d] dark:text-foreground">{selected.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEmployeeId(null);
                        setQuery("");
                        setListOpen(true);
                      }}
                      className="rounded p-0.5 text-[#6b7785] hover:bg-[#f4f5f7]"
                      aria-label="Clear employee"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    {listOpen && filtered.length ? (
                      <ul className="absolute bottom-full z-10 mb-1 max-h-56 w-full overflow-auto rounded-md border border-[#dfe1e6] bg-white py-1 shadow-lg dark:border-border dark:bg-surface">
                        {filtered.map((e) => (
                          <li key={e.id}>
                            <button
                              type="button"
                              className="w-full px-3 py-2 text-left text-[14px] text-[#172b4d] hover:bg-[#deebff] dark:text-foreground dark:hover:bg-primary-soft"
                              onClick={() => {
                                setEmployeeId(e.id);
                                setListOpen(false);
                                setQuery("");
                              }}
                            >
                              {e.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="flex h-11 items-center gap-2 rounded-md border border-[#4c9aff] bg-white px-3 ring-2 ring-[#4c9aff]/25 dark:border-primary dark:bg-surface">
                      <UserRound className="size-4 shrink-0 text-[#6b7785]" aria-hidden />
                      <input
                        autoFocus
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setListOpen(true);
                        }}
                        onFocus={() => setListOpen(true)}
                        placeholder="Search employees..."
                        className="min-w-0 flex-1 bg-transparent text-[14px] text-[#172b4d] outline-none placeholder:text-[#6b7785] dark:text-foreground"
                        aria-label="Search employees"
                      />
                      <ChevronDown className="size-4 shrink-0 text-[#6b7785]" aria-hidden />
                    </div>
                  </div>
                )}
              </div>

              {selected ? (
                <label className="block text-[13px] font-medium text-[#172b4d] dark:text-foreground">
                  Pay period
                  <select
                    className="mt-1.5 h-11 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] dark:border-border dark:bg-surface"
                    value={week}
                    onChange={(e) => setWeek(e.target.value)}
                  >
                    {weeks.map((m) => (
                      <option key={m} value={m}>
                        {fmtWeekEnding(m)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <div className="flex justify-end gap-2 border-t border-[#ebecf0] pt-4 dark:border-border">
                <button
                  type="button"
                  onClick={close}
                  className="h-9 rounded-md border border-[#42526e] bg-white px-3.5 text-[14px] font-semibold text-[#172b4d] hover:bg-[#f4f5f7] dark:border-[#9aa8c4] dark:bg-[#1a2540] dark:text-white dark:hover:bg-[#24355c]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!employeeId || !week}
                  onClick={create}
                  className={cn(
                    "h-9 rounded-md px-3.5 text-[14px] font-medium text-white disabled:opacity-50 dark:text-black",
                    employeeId ? "bg-[#0052cc] hover:bg-[#0747a6] dark:bg-primary dark:hover:bg-primary-hover" : "bg-[#6b7785] dark:text-white",
                  )}
                >
                  Create
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
