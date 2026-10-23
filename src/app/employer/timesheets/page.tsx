import { redirect } from "next/navigation";

/** Timesheets live under Payroll (Xero-style Employee management). */
export default async function TimesheetsRedirect({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  redirect(status ? `/employer/payroll/timesheets?status=${encodeURIComponent(status)}` : "/employer/payroll/timesheets");
}
