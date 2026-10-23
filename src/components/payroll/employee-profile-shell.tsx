"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";

export const EMPLOYEE_TABS = [
  { id: "details", label: "Details" },
  { id: "employment", label: "Employment" },
  { id: "taxes", label: "Taxes" },
  { id: "leave", label: "Leave" },
  { id: "bank", label: "Bank Accounts" },
  { id: "payslips", label: "Payslips" },
  { id: "pay-template", label: "Pay Template" },
  { id: "opening-balances", label: "Opening Balances" },
  { id: "files", label: "Files" },
  { id: "notes", label: "Notes" },
] as const;

export type EmployeeTabId = (typeof EMPLOYEE_TABS)[number]["id"];

export function EmployeeProfileShell({
  employeeId,
  employeeName,
  nextPayDay,
  peers,
  tab,
  children,
}: {
  employeeId: string;
  employeeName: string;
  nextPayDay: string;
  peers: { id: string; name: string }[];
  tab: EmployeeTabId;
  children: React.ReactNode;
}) {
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
          <button type="button" className="mt-1 text-[14px] font-medium text-[#6b7785]">
            View
          </button>
        </div>
        <div className="bg-[#f4f5f7] px-4 py-3 dark:bg-surface-subtle">
          <p className="text-[12px] text-[#6b7785]">Earnings YTD</p>
          <button type="button" className="mt-1 text-[14px] font-medium text-[#6b7785]">
            View
          </button>
        </div>
        <div className="bg-[#f4f5f7] px-4 py-3 dark:bg-surface-subtle">
          <p className="text-[12px] text-[#6b7785]">Next pay day</p>
          <p className="mt-1 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{nextPayDay}</p>
        </div>
      </div>

      <nav aria-label="Employee sections" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#dfe1e6] dark:border-border">
        {EMPLOYEE_TABS.map((t) => {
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
