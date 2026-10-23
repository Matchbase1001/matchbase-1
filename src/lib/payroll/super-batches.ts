import type { Employee, PayRun, PayrollProfile } from "@/lib/domain/workforce";

export type SuperBatchStatus = "Paid" | "Unpaid" | "Draft";

export type SuperBatchRow = {
  id: string;
  submissionAt: string;
  submissionDate: string;
  status: SuperBatchStatus;
  amountCents: number;
  approvedAt?: string;
  approvedDate?: string;
  lastUpdatedAt: string;
  lastUpdated: string;
  approvedBy?: string;
  paidAt?: string;
  paidDate?: string;
  periodLabel: string;
  payDate: string;
  contributionCount: number;
};

export type SuperContributionRow = {
  employeeId: string;
  employeeName: string;
  periodLabel: string;
  paymentDate: string;
  type: string;
  fund: string;
  status: SuperBatchStatus;
  amountCents: number;
};

/** Xero-style amount: 1,777.30 (no currency symbol). */
export function audPlain(cents: number): string {
  return new Intl.NumberFormat("en-AU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function fmtSuperDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

function periodLabel(run: PayRun): string {
  const end = new Date(`${run.periodEndsAt.slice(0, 10)}T12:00:00`);
  return `Week ending ${end.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`;
}

export function batchStatus(run: PayRun): SuperBatchStatus {
  if (run.status === "finalised") return "Paid";
  if (run.status === "approved" || run.status === "calculated") return "Unpaid";
  return "Draft";
}

/** One payment batch per pay run that has super amounts. */
export function superBatchesFromPayRuns(
  runs: PayRun[],
  approverNameById: (id: string | undefined) => string | undefined,
): SuperBatchRow[] {
  return runs
    .filter((r) => r.totals.superCents > 0 && r.status !== "cancelled" && r.status !== "reversed")
    .map((r) => {
      const status = batchStatus(r);
      const contributionCount = r.linesByEmployee.filter((l) => l.superCents > 0).length;
      const approvedAt = r.approvedBy ? r.updatedAt : status === "Paid" ? r.createdAt : undefined;
      return {
        id: r.id,
        submissionAt: r.createdAt,
        submissionDate: fmtSuperDate(r.createdAt),
        status,
        amountCents: r.totals.superCents,
        approvedAt,
        approvedDate: approvedAt ? fmtSuperDate(approvedAt) : undefined,
        lastUpdatedAt: r.updatedAt,
        lastUpdated: fmtSuperDate(r.updatedAt),
        approvedBy:
          approverNameById(r.approvedBy) ??
          (r.createdBy ? approverNameById(r.createdBy) : undefined),
        paidAt: status === "Paid" ? r.payDate : undefined,
        paidDate: status === "Paid" ? fmtSuperDate(r.payDate) : undefined,
        periodLabel: periodLabel(r),
        payDate: fmtSuperDate(r.payDate),
        contributionCount,
      };
    })
    .sort((a, b) => b.submissionAt.localeCompare(a.submissionAt) || b.id.localeCompare(a.id));
}

export function superContributionsForRun(
  run: PayRun,
  employees: Employee[],
  profiles: PayrollProfile[],
): SuperContributionRow[] {
  const status = batchStatus(run);
  return run.linesByEmployee
    .filter((l) => l.superCents > 0)
    .map((l) => {
      const emp = employees.find((e) => e.id === l.employeeId);
      const profile = profiles.find((p) => p.employeeId === l.employeeId);
      return {
        employeeId: l.employeeId,
        employeeName: emp?.fullName ?? l.employeeId,
        periodLabel: periodLabel(run),
        paymentDate: fmtSuperDate(run.payDate),
        type: "SGC",
        fund: profile?.superFundLabel?.trim() || "Default fund (synthetic)",
        status,
        amountCents: l.superCents,
      };
    })
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}
