import type { Permission } from "@/lib/access/permissions";

/** Shared employee profile tabs — kept outside `"use client"` so server pages can import safely. */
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

/** Minimum permission to view tab content (server must not load unauthorised fields). */
export const EMPLOYEE_TAB_VIEW_PERMISSION: Record<EmployeeTabId, Permission> = {
  details: "employees:view",
  employment: "employees:view",
  leave: "employees:view",
  taxes: "payroll:view",
  bank: "payroll:view",
  payslips: "payroll:view",
  "pay-template": "payroll:view",
  "opening-balances": "payroll:view",
  files: "payroll:view",
  notes: "payroll:view",
};

export function isEmployeeTabId(value: string | undefined | null): value is EmployeeTabId {
  return !!value && EMPLOYEE_TABS.some((t) => t.id === value);
}

export function canViewEmployeeTab(can: (p: Permission) => boolean, tab: EmployeeTabId): boolean {
  const required = EMPLOYEE_TAB_VIEW_PERMISSION[tab];
  if (required === "employees:view") return can("employees:view") || can("payroll:view");
  return can(required) || can("payroll:manage_data");
}
