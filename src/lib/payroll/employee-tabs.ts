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

export function isEmployeeTabId(value: string | undefined | null): value is EmployeeTabId {
  return !!value && EMPLOYEE_TABS.some((t) => t.id === value);
}
