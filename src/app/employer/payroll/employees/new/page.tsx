import type { Metadata } from "next";
import Link from "next/link";
import { AddEmployeeForm } from "@/components/payroll/add-employee-form";
import { PayrollMenuDropdown, XeroPanel } from "@/components/payroll/payroll-chrome";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "New employee · Payroll" };

export default async function NewEmployeePage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const ctx = await requireEmployer();
  if (!ctx.can("employees:view") && !ctx.can("payroll:view") && !ctx.can("payroll:manage_data")) {
    throw new AuthorizationError("Your access doesn't include adding employees.");
  }
  const { mode } = await searchParams;
  const kind = mode === "invite" || mode === "bulk" ? mode : "manual";

  return (
    <div>
      <div className="mb-3">
        <PayrollMenuDropdown />
      </div>
      <p className="mb-1 text-[13px] text-[#6b7785]">
        <Link href="/employer/payroll/employees" className="hover:text-[#0052cc] dark:hover:text-primary">
          Employees
        </Link>
        {" > "}
        New employee
      </p>

      {kind === "invite" ? (
        <XeroPanel className="mx-auto max-w-2xl p-6">
          <h1 className="text-[18px] font-semibold text-[#172b4d] dark:text-foreground">Invite to self-onboard</h1>
          <p className="mt-2 text-[14px] text-[#6b7785]">
            Send a company invitation from Talent / People so the candidate accepts and provides details. For a blank payroll record now, use Add manually.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/employer/candidates" className="rounded-md bg-[#0052cc] px-3.5 py-2 text-[14px] font-medium text-white dark:bg-primary">
              Open Talent
            </Link>
            <Link href="/employer/payroll/employees/new?mode=manual" className="rounded-md border border-[#dfe1e6] px-3.5 py-2 text-[14px] font-medium dark:border-border">
              Add manually instead
            </Link>
          </div>
        </XeroPanel>
      ) : kind === "bulk" ? (
        <XeroPanel className="mx-auto max-w-2xl p-6">
          <h1 className="text-[18px] font-semibold text-[#172b4d] dark:text-foreground">Bulk import</h1>
          <p className="mt-2 text-[14px] text-[#6b7785]">
            CSV bulk import is not enabled in this demo. Add employees one at a time, or bring them in via invitation / offer onboarding.
          </p>
          <Link href="/employer/payroll/employees/new?mode=manual" className="mt-4 inline-block rounded-md bg-[#0052cc] px-3.5 py-2 text-[14px] font-medium text-white dark:bg-primary">
            Add manually
          </Link>
        </XeroPanel>
      ) : (
        <AddEmployeeForm />
      )}
    </div>
  );
}
