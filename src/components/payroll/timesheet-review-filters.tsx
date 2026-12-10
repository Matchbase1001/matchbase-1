import Link from "next/link";
import { DateField } from "@/components/ui/date-field";
import {
  buildTimesheetReviewHref,
  type TimesheetReviewQuery,
} from "@/lib/workforce/timesheet-review";

const BASE = "/employer/payroll/timesheets";

const fieldClass =
  "h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[13px] text-[#172b4d] focus-visible:border-[#4c9aff] focus-visible:outline-none dark:border-border dark:bg-surface dark:text-foreground";

/** GET form that preserves period / workplace / role / employee / status query state. */
export function TimesheetReviewFilters({
  query,
  workplaces,
  roles,
  employees,
}: {
  query: TimesheetReviewQuery;
  workplaces: string[];
  roles: string[];
  employees: { id: string; name: string }[];
}) {
  const clearHref = buildTimesheetReviewHref(BASE, { status: query.status === "missing" ? "missing" : "all" });

  return (
    <form
      action={BASE}
      method="get"
      className="mb-3 grid gap-2 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] p-3 sm:grid-cols-2 lg:grid-cols-6 dark:border-border dark:bg-surface-subtle"
    >
      {query.status !== "all" ? <input type="hidden" name="status" value={query.status} /> : null}
      <label className="block text-[12px] font-medium text-[#6b7785]">
        From
        <DateField name="from" defaultValue={query.from ?? ""} className={`mt-1 ${fieldClass}`} />
      </label>
      <label className="block text-[12px] font-medium text-[#6b7785]">
        To
        <DateField name="to" defaultValue={query.to ?? ""} className={`mt-1 ${fieldClass}`} />
      </label>
      <label className="block text-[12px] font-medium text-[#6b7785]">
        Workplace
        <select name="workplace" defaultValue={query.workplace ?? ""} className={`mt-1 ${fieldClass}`}>
          <option value="">All workplaces</option>
          {workplaces.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-[12px] font-medium text-[#6b7785]">
        Role
        <select name="role" defaultValue={query.role ?? ""} className={`mt-1 ${fieldClass}`}>
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-[12px] font-medium text-[#6b7785]">
        Employee
        <select name="employeeId" defaultValue={query.employeeId ?? ""} className={`mt-1 ${fieldClass}`}>
          <option value="">All employees</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <button
          type="submit"
          className="inline-flex h-9 items-center rounded-md bg-[#0052cc] px-3 text-[13px] font-medium text-white hover:bg-[#0747a6]"
        >
          Apply
        </button>
        <Link
          href={clearHref}
          className="inline-flex h-9 items-center rounded-md border border-[#dfe1e6] bg-white px-3 text-[13px] font-medium text-[#42526e] hover:bg-[#ebecf0] dark:border-border dark:bg-surface dark:text-muted-foreground"
        >
          Clear
        </Link>
      </div>
    </form>
  );
}
