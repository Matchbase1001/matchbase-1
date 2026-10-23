"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/overlay";

const OPTIONS = [
  {
    href: "/employer/payroll/employees/new?mode=invite",
    title: "Invite to self-onboard",
    description: "Employees provide their payroll details",
  },
  {
    href: "/employer/payroll/employees/new?mode=manual",
    title: "Add manually",
    description: "Fill in your employee’s details manually",
  },
  {
    href: "/employer/payroll/employees/new?mode=bulk",
    title: "Bulk import",
    description: "Import multiple employees at once",
  },
] as const;

/** Xero-style New employee ▾ primary action. */
export function NewEmployeeMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white hover:bg-[#0747a6] dark:bg-primary dark:hover:bg-primary-hover"
        >
          New employee
          <ChevronDown className="size-4 opacity-90" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[320px] p-1 shadow-xl">
        {OPTIONS.map((o) => (
          <Link
            key={o.href}
            href={o.href}
            className="block rounded-md px-3 py-2.5 hover:bg-[#f4f5f7] dark:hover:bg-neutral-bg"
          >
            <p className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{o.title}</p>
            <p className="text-[13px] text-[#6b7785]">{o.description}</p>
          </Link>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
