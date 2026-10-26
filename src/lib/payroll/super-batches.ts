import type { Employee, PayRun, PayrollProfile, SuperPaymentStatus } from "@/lib/domain/workforce";

export type SuperBatchStatus = "Paid" | "Unpaid" | "Awaiting approval" | "Draft";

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
  dueDate: string;
  periodLabel: string;
  payDate: string;
  contributionCount: number;
  superPaymentStatus?: SuperPaymentStatus;
};

export type SuperContributionRow = {
  employeeId: string;
  employeeName: string;
  periodLabel: string;
  paymentDate: string;
  dueDate: string;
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

export function periodLabelForRun(run: PayRun): string {
  const end = new Date(`${run.periodEndsAt.slice(0, 10)}T12:00:00`);
  return `Week ending ${end.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`;
}

export function batchStatus(run: PayRun): SuperBatchStatus {
  if (run.superPayment?.status === "paid") return "Paid";
  if (run.superPayment?.status === "awaiting_code") return "Awaiting approval";
  if (run.superPayment?.status === "unpaid") return "Unpaid";
  // Legacy finalised runs without an explicit lodgement record count as Paid.
  if (run.status === "finalised") return "Paid";
  if (
    run.totals.superCents > 0 &&
    (run.status === "approved" ||
      run.status === "calculated" ||
      run.status === "draft" ||
      run.status === "needs_recalculation")
  ) {
    return "Unpaid";
  }
  return "Draft";
}

/**
 * First-time demo heal: if every finalised super batch is legacy-Paid and none
 * are still unpaid / awaiting code, mark the latest as Unpaid so Action required appears.
 */
export function ensureDemoUnpaidSuperBatch(runs: PayRun[]): boolean {
  if (!runs.some((r) => r.totals.superCents > 0)) return false;
  if (runs.some((r) => r.superPayment?.status === "unpaid" || r.superPayment?.status === "awaiting_code")) {
    return false;
  }
  const latest = [...runs]
    .filter((r) => r.totals.superCents > 0 && r.status !== "cancelled" && r.status !== "reversed")
    .sort((a, b) => b.payDate.localeCompare(a.payDate) || b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!latest) return false;
  // Prefer a finalised run so wage history stays intact while super lodgement is open.
  const target =
    [...runs]
      .filter((r) => r.status === "finalised" && r.totals.superCents > 0 && r.superPayment?.status !== "paid")
      .sort((a, b) => b.payDate.localeCompare(a.payDate))[0] ?? latest;
  if (target.superPayment?.status === "paid") return false;
  target.superPayment = { status: "unpaid" };
  if (target.status === "calculated" || target.status === "approved" || target.status === "draft") {
    // Keep as unpaid via batchStatus; no status change required.
  }
  return true;
}

type DemoSuperSeedOrg = {
  orgId: string;
  employeeIds: string[];
  payScheduleId?: string;
};

/**
 * Seeds paid + unpaid Automatic Super batches when an org has employees but no
 * super pay-run history (so Superannuation tab is never empty in demo).
 * Idempotent via fixed pay-run ids per org.
 */
export function ensureDemoSuperPaymentHistory(
  runs: PayRun[],
  orgs: DemoSuperSeedOrg[],
  nowIso = new Date().toISOString(),
): boolean {
  let changed = false;
  for (const org of orgs) {
    if (!org.employeeIds.length) continue;
    const orgRuns = runs.filter((r) => r.orgId === org.orgId && r.totals.superCents > 0);
    if (orgRuns.length > 0) continue;

    const unpaidId = `pr_super_unpaid_${org.orgId}`;
    const paidId = `pr_super_paid_${org.orgId}`;
    if (runs.some((r) => r.id === unpaidId || r.id === paidId)) continue;

    const employees = org.employeeIds.slice(0, 4);
    const lineFor = (employeeId: string, superCents: number) => ({
      employeeId,
      lines: [{ code: "SGC", label: "Super guarantee", kind: "super" as const, amountCents: superCents }],
      grossCents: Math.round(superCents / 0.115),
      taxCents: 0,
      superCents,
      netCents: Math.round(superCents / 0.115),
    });

    const paidLines = employees.map((id, i) => lineFor(id, 12_500 + i * 1_750));
    const unpaidLines = employees.map((id, i) => lineFor(id, 15_200 + i * 2_100));
    const sum = (lines: typeof paidLines) =>
      lines.reduce(
        (a, l) => ({
          grossCents: a.grossCents + l.grossCents,
          taxCents: a.taxCents + l.taxCents,
          superCents: a.superCents + l.superCents,
          netCents: a.netCents + l.netCents,
        }),
        { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 },
      );

    const paidAt = new Date(nowIso);
    paidAt.setDate(paidAt.getDate() - 21);
    const unpaidAt = new Date(nowIso);
    unpaidAt.setDate(unpaidAt.getDate() - 7);

    const isoDay = (d: Date) => d.toISOString().slice(0, 10);
    const period = (end: Date) => {
      const start = new Date(end);
      start.setDate(start.getDate() - 6);
      return {
        periodStartsAt: `${isoDay(start)}T00:00:00.000Z`,
        periodEndsAt: `${isoDay(end)}T23:59:59.999Z`,
        payDate: isoDay(end),
      };
    };

    const paidPeriod = period(paidAt);
    const unpaidPeriod = period(unpaidAt);
    const paidTotals = sum(paidLines);
    const unpaidTotals = sum(unpaidLines);

    runs.push({
      id: paidId,
      orgId: org.orgId,
      payScheduleId: org.payScheduleId,
      ...paidPeriod,
      status: "finalised",
      synthetic: true,
      rulePackId: "demo-super-seed",
      inputSnapshot: [],
      linesByEmployee: paidLines,
      totals: paidTotals,
      superPayment: {
        status: "paid",
        submittedAt: paidAt.toISOString(),
        paidAt: paidAt.toISOString(),
        channel: "sms",
      },
      version: 1,
      createdAt: paidAt.toISOString(),
      updatedAt: paidAt.toISOString(),
    });

    runs.push({
      id: unpaidId,
      orgId: org.orgId,
      payScheduleId: org.payScheduleId,
      ...unpaidPeriod,
      status: "finalised",
      synthetic: true,
      rulePackId: "demo-super-seed",
      inputSnapshot: [],
      linesByEmployee: unpaidLines,
      totals: unpaidTotals,
      superPayment: { status: "unpaid" },
      version: 1,
      createdAt: unpaidAt.toISOString(),
      updatedAt: unpaidAt.toISOString(),
    });

    changed = true;
  }
  return ensureDemoUnpaidSuperBatch(runs) || changed;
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
      const approvedAt =
        r.superPayment?.submittedAt ??
        (r.approvedBy ? r.updatedAt : status === "Paid" ? r.createdAt : undefined);
      const paidAt = r.superPayment?.paidAt ?? (status === "Paid" ? r.payDate : undefined);
      return {
        id: r.id,
        submissionAt: r.superPayment?.submittedAt ?? r.createdAt,
        submissionDate: fmtSuperDate(r.superPayment?.submittedAt ?? r.createdAt),
        status,
        amountCents: r.totals.superCents,
        approvedAt,
        approvedDate: approvedAt ? fmtSuperDate(approvedAt) : undefined,
        lastUpdatedAt: r.updatedAt,
        lastUpdated: fmtSuperDate(r.updatedAt),
        approvedBy:
          approverNameById(r.approvedBy) ??
          (r.createdBy ? approverNameById(r.createdBy) : undefined),
        paidAt,
        paidDate: paidAt ? fmtSuperDate(paidAt) : undefined,
        dueDate: fmtSuperDate(r.payDate),
        periodLabel: periodLabelForRun(r),
        payDate: fmtSuperDate(r.payDate),
        contributionCount,
        superPaymentStatus: r.superPayment?.status,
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
        periodLabel: periodLabelForRun(run),
        paymentDate: fmtSuperDate(run.payDate),
        dueDate: fmtSuperDate(rDue(run)),
        type: "SGC",
        fund: profile?.superFundLabel?.trim() || "Default fund (synthetic)",
        status,
        amountCents: l.superCents,
      };
    })
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}

function rDue(run: PayRun): string {
  // Due = pay date + a few days (Payday super style demo).
  const d = new Date(`${run.payDate.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!user || !domain) return "***";
  const head = user[0] ?? "*";
  const tail = user.length > 1 ? user[user.length - 1] : "";
  return `${head}***${tail}@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "******";
  return `${digits.slice(0, 2)}*****${digits.slice(-4)}`;
}
