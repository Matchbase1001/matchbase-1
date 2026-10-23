import type { Metadata } from "next";
import Link from "next/link";
import { MoreVertical } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { TimesheetEmployerActions, TimesheetForm } from "@/components/workforce/actions";
import {
  formatHours,
  periodLabel,
  timesheetFilter,
  timesheetHours,
  type TimesheetFilter,
} from "@/lib/payroll/display";
import { weekMondayDate } from "@/lib/payroll/timesheet-week";
import {
  XeroFilterPill,
  XeroPageHeader,
  XeroPanel,
  XeroPrimaryButton,
  XeroStatusPill,
} from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Timesheets · Payroll" };

const FILTERS: { id: TimesheetFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending Approval" },
  { id: "draft", label: "Draft" },
  { id: "approved", label: "Approved" },
  { id: "declined", label: "Declined" },
  { id: "missing", label: "Missing" },
  { id: "processed", label: "Processed" },
];

export default async function PayrollTimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const ctx = await requireEmployer("timesheets:approve");
  const { status: statusParam } = await searchParams;
  const filter: TimesheetFilter = FILTERS.some((f) => f.id === statusParam) ? (statusParam as TimesheetFilter) : "all";
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const rows = (state.timesheets ?? []).filter((t) => t.orgId === ctx.org.id);
  const counts = FILTERS.reduce(
    (acc, f) => {
      acc[f.id] = f.id === "all" ? rows.length : f.id === "missing" ? 0 : rows.filter((t) => timesheetFilter(t) === f.id).length;
      return acc;
    },
    {} as Record<TimesheetFilter, number>,
  );
  const visible = filter === "all" ? rows : filter === "missing" ? [] : rows.filter((t) => timesheetFilter(t) === filter);
  visible.sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  return (
    <>
      <XeroPageHeader
        title="Timesheets"
        actions={<XeroPrimaryButton href="#create">Create timesheet</XeroPrimaryButton>}
      />

      <XeroPanel className="mb-4">
        <div className="grid grid-cols-2 divide-x divide-[#dfe1e6] sm:grid-cols-4 dark:divide-border">
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Period</p>
            <button type="button" className="mt-1 text-left text-[15px] font-medium text-[#172b4d] dark:text-foreground">
              All open sheets ▾
            </button>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Pending Approval</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">{counts.pending}</p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Draft</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">{counts.draft}</p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Declined</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">{counts.declined}</p>
          </div>
        </div>
      </XeroPanel>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <XeroFilterPill key={f.id} href={`/employer/payroll/timesheets?status=${f.id}`} active={filter === f.id}>
            {f.id === "all" || f.id === "missing" ? f.label : `${f.label} (${counts[f.id]})`}
          </XeroFilterPill>
        ))}
      </div>

      <XeroPanel>
        {!visible.length ? (
          <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">
            {filter === "missing" ? "Missing timesheets aren’t tracked yet." : "No timesheets in this view."}
          </p>
        ) : (
          <ul className="divide-y divide-[#ebecf0] dark:divide-border">
            {visible.map((t) => {
              const emp = employees.find((e) => e.id === t.employeeId);
              const bucket = timesheetFilter(t);
              const statusLabel =
                bucket === "processed"
                  ? "Processed"
                  : bucket === "pending"
                    ? "Pending approval"
                    : bucket === "declined"
                      ? "Declined"
                      : t.status === "approved"
                        ? "Approved"
                        : "Draft";
              const week = weekMondayDate(t.startsAt, t.timezone || ctx.org.settings.timezone || "Australia/Sydney");
              const href = `/employer/payroll/timesheets/${t.employeeId}?week=${week}`;
              return (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#fafbfc] dark:hover:bg-surface-subtle">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={href} className="text-[15px] font-semibold text-[#172b4d] hover:text-[#0052cc] dark:text-foreground dark:hover:text-primary">
                        {emp?.fullName ?? t.employeeId}
                      </Link>
                      <XeroStatusPill>{statusLabel}</XeroStatusPill>
                      {t.source === "roster" ? <XeroStatusPill>From roster</XeroStatusPill> : null}
                    </div>
                    <p className="mt-0.5 text-[14px] text-[#172b4d] dark:text-foreground">
                      <Link href={href} className="hover:underline">
                        {periodLabel(t.startsAt, t.endsAt)}
                      </Link>
                    </p>
                    <p className="text-[13px] text-[#6b7785]">Last edited {t.updatedAt.slice(0, 10)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Link href={href} className="text-[15px] font-medium text-[#172b4d] tabular-nums dark:text-foreground">
                      {formatHours(timesheetHours(t))}
                    </Link>
                    <TimesheetEmployerActions timesheetId={t.id} status={t.status} />
                    <Link href={href} className="rounded p-1 text-[#6b7785] hover:bg-[#ebecf0]" aria-label="Open timesheet">
                      <MoreVertical className="size-5" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </XeroPanel>

      <section id="create" className="mt-8 scroll-mt-24">
        <XeroPanel className="p-5">
          <h2 className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Create timesheet</h2>
          <p className="mt-1 mb-4 text-[14px] text-[#6b7785]">
            Roster confirmations already insert approved hours. Use this for unrostered exceptions only.
          </p>
          {!employees.length ? (
            <p className="text-[14px] text-[#6b7785]">Add employees first.</p>
          ) : (
            employees.map((e) => (
              <div key={e.id} className="mb-4 border-t border-[#ebecf0] pt-3 first:border-0 first:pt-0 dark:border-border">
                <p className="mb-1 text-[14px] font-medium text-[#172b4d] dark:text-foreground">{e.fullName}</p>
                <TimesheetForm employeeId={e.id} />
              </div>
            ))
          )}
        </XeroPanel>
      </section>
    </>
  );
}
