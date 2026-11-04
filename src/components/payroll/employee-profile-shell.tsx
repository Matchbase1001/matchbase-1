"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { EMPLOYEE_TABS, type EmployeeTabId } from "@/lib/payroll/employee-tabs";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";

export type { EmployeeTabId };

export function EmployeeProfileShell({
  employeeId,
  employeeName,
  nextPayDay,
  peers,
  tab,
  visibleTabs = EMPLOYEE_TABS,
  children,
}: {
  employeeId: string;
  employeeName: string;
  nextPayDay: string;
  peers: { id: string; name: string }[];
  tab: EmployeeTabId;
  /** Permission-filtered tabs — never rely on CSS hide for access control. */
  visibleTabs?: readonly { id: EmployeeTabId; label: string }[];
  children: React.ReactNode;
}) {
  const tabs = visibleTabs.length ? visibleTabs : EMPLOYEE_TABS;
  return (
    <div>
      <div className="mb-3">
        <PayrollMenuDropdown />
      </div>
      <p className="text-[13px] text-[#6b7785]">
        <Link href="/employer/payroll/employees" className="hover:text-[#0052cc] dark:hover:text-primary">
          Employees
        </Link>
        {" > "}
        {employeeName}
      </p>
      <h1 className="mt-1 text-[26px] font-semibold text-[#172b4d] dark:text-foreground">Employees</h1>

      <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#dfe1e6] bg-[#dfe1e6] sm:grid-cols-4 dark:border-border dark:bg-border">
        <div className="bg-[#f4f5f7] px-4 py-3 dark:bg-surface-subtle">
          <p className="text-[12px] text-[#6b7785]">Employee</p>
          <label className="mt-1 flex items-center gap-1 text-[15px] font-semibold text-[#0052cc] dark:text-primary">
            <select
              className="max-w-full bg-transparent font-semibold outline-none"
              value={employeeId}
              onChange={(e) => {
                window.location.href = `/employer/payroll/employees/${e.target.value}?tab=${tab}`;
              }}
            >
              {peers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <ChevronDown className="size-4 shrink-0" aria-hidden />
          </label>
        </div>
        <div className="bg-[#f4f5f7] px-4 py-3 dark:bg-surface-subtle">
          <p className="text-[12px] text-[#6b7785]">Annual salary</p>
          <Link
            href={`/employer/payroll/employees/${employeeId}?tab=pay-template`}
            className="mt-1 inline-block text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary"
          >
            View pay template
          </Link>
          <p className="mt-1 text-[11px] text-[#6b7785]">Live annualised salary is not calculated until a reviewed rule pack is selected.</p>
        </div>
        <div className="bg-[#f4f5f7] px-4 py-3 dark:bg-surface-subtle">
          <p className="text-[12px] text-[#6b7785]">Earnings YTD</p>
          <Link
            href={`/employer/payroll/employees/${employeeId}?tab=payslips`}
            className="mt-1 inline-block text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary"
          >
            View payslips
          </Link>
          <p className="mt-1 text-[11px] text-[#6b7785]">YTD totals come from finalised payslips — not a separate synthetic rollup.</p>
        </div>
        <div className="bg-[#f4f5f7] px-4 py-3 dark:bg-surface-subtle">
          <p className="text-[12px] text-[#6b7785]">Next pay day</p>
          <p className="mt-1 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{nextPayDay}</p>
        </div>
      </div>

      <nav aria-label="Employee sections" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#dfe1e6] dark:border-border">
        {tabs.map((t) => {
          const active = t.id === tab;
          return (
            <Link
              key={t.id}
              href={`/employer/payroll/employees/${employeeId}?tab=${t.id}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[14px] font-medium whitespace-nowrap",
                active
                  ? "border-[#172b4d] text-[#172b4d] dark:border-foreground dark:text-foreground"
                  : "border-transparent text-[#0052cc] hover:text-[#0747a6] dark:text-primary",
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-5">{children}</div>
    </div>
  );
}
