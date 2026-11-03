import type { PayLine, RulePack } from "@/lib/domain/workforce";
import { nextLocalMidnight, zonedParts } from "@/lib/workforce/intervals";
import type { CalculatePayWithPackOptions, PayEmploymentCategory, VersionedRulePack } from "@/lib/payroll/rule-packs/types";
import { packForcesSyntheticPayRun } from "@/lib/payroll/rule-packs/types";
import { calculateSalaryForPeriod } from "@/lib/payroll/salary-period";

/** Integer-cents payroll math (exact BigInt bps multiplication). Never floating-point currency, never browser-supplied net pay. */
export const mulBps = (cents: number, bps: number): number => {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(bps)) throw new UnsupportedPayrollCase("Money values must be safe integers (cents/bps).");
  const n = BigInt(cents) * BigInt(bps);
  const rounded = (n + BigInt(5_000)) / BigInt(10_000);
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new UnsupportedPayrollCase("Money result exceeds safe integer range.");
  return Number(rounded);
};

export interface CalcEntry {
  startsAt: string;
  endsAt: string;
  unpaidBreakMinutes: number;
  timezone: string;
}

export interface CalcResult {
  lines: PayLine[];
  grossCents: number;
  taxCents: number;
  superCents: number;
  netCents: number;
  payableMinutes: number;
  /** True when the pack is not reviewed — pay runs must stay synthetic. */
  forcesSynthetic?: boolean;
}

export class UnsupportedPayrollCase extends Error {}

function assertPackStatus(rule: RulePack) {
  if (rule.status !== "synthetic" && rule.status !== "pending_review" && rule.status !== "reviewed") {
    throw new UnsupportedPayrollCase(`Rule pack ${rule.id} has unsupported status.`);
  }
}

function effectiveHourlyCents(rule: RulePack, category: PayEmploymentCategory, hourlyRateCents: number): number {
  if (category === "casual" && rule.casualLoadingBps) {
    return mulBps(hourlyRateCents, 10_000 + rule.casualLoadingBps);
  }
  return hourlyRateCents;
}

function calculateHourlyPay(entries: CalcEntry[], rule: RulePack, hourlyRateCents: number, category: PayEmploymentCategory): CalcResult {
  if (!entries.length) throw new UnsupportedPayrollCase("No approved timesheets to calculate.");
  for (const e of entries) {
    const start = new Date(e.startsAt).getTime(),
      end = new Date(e.endsAt).getTime();
    if (!(end > start)) throw new UnsupportedPayrollCase("Timesheet end must be after start.");
    if (end - start > 24 * 3_600_000) throw new UnsupportedPayrollCase("Timesheet exceeds 24 hours and needs review.");
    const paidMs = end - start - e.unpaidBreakMinutes * 60_000;
    if (paidMs <= 0) throw new UnsupportedPayrollCase("Timesheet has no payable time after unpaid breaks.");
    const d = new Date(e.startsAt).toISOString().slice(0, 10);
    if (d < rule.effectiveFrom || (rule.effectiveTo && d > rule.effectiveTo)) throw new UnsupportedPayrollCase(`Rule pack ${rule.id} does not cover ${d}.`);
  }
  const rate = effectiveHourlyCents(rule, category, hourlyRateCents);
  let ordinaryLeft = rule.weeklyOrdinaryMinutes;
  const buckets = new Map<string, { minutes: number; multiplierBps: number }>();
  let payableMinutes = 0;
  for (const e of [...entries].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const totalMins = Math.round((new Date(e.endsAt).getTime() - new Date(e.startsAt).getTime()) / 60_000) - e.unpaidBreakMinutes;
    payableMinutes += totalMins;
    let cursor = new Date(e.startsAt).getTime();
    const endMs = new Date(e.endsAt).getTime();
    let remaining = totalMins;
    while (cursor < endMs && remaining > 0) {
      const dayEnd = Math.min(endMs, nextLocalMidnight(new Date(cursor), e.timezone).getTime());
      const dayMins = Math.min(remaining, Math.round((dayEnd - cursor) / 60_000));
      let mins = dayMins;
      const weekday = zonedParts(new Date(cursor), e.timezone).weekday;
      const penalty = rule.penaltyBpsByWeekday[weekday] ?? 10_000;
      while (mins > 0) {
        const ordinary = ordinaryLeft > 0;
        const take = ordinary ? Math.min(mins, ordinaryLeft) : mins;
        const mult = ordinary ? penalty : Math.max(penalty, rule.overtimeMultiplierBps);
        const key = `${ordinary ? "ordinary" : "overtime"}-${mult}`;
        buckets.set(key, { minutes: (buckets.get(key)?.minutes ?? 0) + take, multiplierBps: mult });
        if (ordinary) ordinaryLeft -= take;
        mins -= take;
      }
      remaining -= dayMins;
      cursor = dayEnd;
    }
  }
  const packLabel =
    rule.status === "pending_review"
      ? "provisional pack — pending Fair Work verification"
      : rule.status === "reviewed"
        ? "reviewed rule pack"
        : "synthetic rule pack";
  const loadingNote = category === "casual" && rule.casualLoadingBps ? `; casual loading ${(rule.casualLoadingBps / 100).toFixed(0)}%` : "";
  const lines: PayLine[] = [];
  let gross = 0;
  for (const [key, b] of buckets) {
    const amount = mulBps(Math.round((b.minutes * rate) / 60), b.multiplierBps);
    gross += amount;
    lines.push({
      code: key,
      label: key.startsWith("overtime")
        ? `Overtime @ ${(b.multiplierBps / 10_000).toFixed(2)}× (${packLabel}${loadingNote})`
        : `Ordinary @ ${(b.multiplierBps / 10_000).toFixed(2)}× (${packLabel}${loadingNote})`,
      kind: "earning",
      minutes: b.minutes,
      amountCents: amount,
    });
  }
  const tax = mulBps(gross, rule.withholdingBps);
  const superCents = mulBps(gross, rule.superBps);
  if (tax) lines.push({ code: "withholding_synthetic", label: "Withholding (synthetic flat rate — not ATO-calculated)", kind: "tax", amountCents: -tax });
  if (superCents) lines.push({ code: "super_synthetic", label: "Super guarantee (synthetic — not paid or reported by this file)", kind: "super", amountCents: superCents });
  return {
    lines,
    grossCents: gross,
    taxCents: tax,
    superCents,
    netCents: gross - tax,
    payableMinutes,
    forcesSynthetic: packForcesSyntheticPayRun(rule.status),
  };
}

/**
 * Synthetic / provisional calculation. Fails closed when the rule pack does
 * not cover an entry date, the pack status is unknown, or entries are invalid.
 * A non-reviewed result can never be used for live payment (gated at export/payment).
 */
export function calculatePay(entries: CalcEntry[], rule: RulePack, hourlyRateCents: number = rule.baseHourlyCents): CalcResult {
  assertPackStatus(rule);
  return calculateHourlyPay(entries, rule, hourlyRateCents, "part_time");
}

/**
 * Pack-aware calculation with employment category (casual loading, salaried weekly).
 * Explicitly rejects termination complexities, multi-pack backpay without snapshot, and cross-border work.
 */
export function calculatePayWithPack(
  entries: CalcEntry[],
  pack: VersionedRulePack | RulePack,
  opts: CalculatePayWithPackOptions,
): CalcResult {
  assertPackStatus(pack);
  if (opts.crossBorderWork) {
    throw new UnsupportedPayrollCase("Cross-border work is outside launch scope (Australia only).");
  }
  if (opts.backpaySpansPackVersionsWithoutSnapshot) {
    throw new UnsupportedPayrollCase("Backpay spanning multiple rule-pack versions without an input snapshot is unsupported.");
  }
  if (opts.terminationFinalPay) {
    // Only an unused-leave estimate stub is allowed — never full termination calc.
    const leave = opts.unusedLeaveEstimateCents ?? 0;
    if (!Number.isSafeInteger(leave) || leave < 0) throw new UnsupportedPayrollCase("Unused leave estimate must be a non-negative integer cent amount.");
    const lines: PayLine[] = [];
    if (leave > 0) {
      lines.push({
        code: "termination_leave_estimate_stub",
        label: "Unused leave estimate stub (not a full termination final pay calculation)",
        kind: "leave",
        amountCents: leave,
      });
    }
    throw new UnsupportedPayrollCase(
      "Termination final-pay complexities beyond an unused-leave estimate stub are unsupported at launch. Record the leave stub separately; do not run full termination through this calculator.",
    );
  }

  const versioned = pack as VersionedRulePack;
  if (versioned.supportedCategories && !versioned.supportedCategories.includes(opts.employmentCategory)) {
    throw new UnsupportedPayrollCase(`Employment category “${opts.employmentCategory}” is not supported by pack ${pack.id}.`);
  }

  if (opts.employmentCategory === "salaried_weekly") {
    if (opts.salaryAndOvertimeRequested) {
      throw new UnsupportedPayrollCase(
        "salary_and_overtime is not supported in the launch calculator — configure salaried (no overtime) or hourly, or wait for verified overtime-on-salary rules.",
      );
    }
    const weekly =
      opts.salaryCentsWeekly ??
      versioned.salariedWeeklyCents ??
      null;
    if (weekly == null || weekly <= 0) {
      throw new UnsupportedPayrollCase(
        "Salaried employees require an explicit salaryCentsWeekly (or a pack salariedWeeklyCents). Missing hourly rate does not imply salary.",
      );
    }
    if (!opts.payFrequency || !opts.periodStart || !opts.periodEnd) {
      throw new UnsupportedPayrollCase(
        "Salaried calculation requires payFrequency and periodStart/periodEnd for the selected pay schedule.",
      );
    }
    let period;
    try {
      period = calculateSalaryForPeriod({
        weeklyCents: weekly,
        frequency: opts.payFrequency,
        periodStart: opts.periodStart,
        periodEnd: opts.periodEnd,
        commenceDate: opts.commenceDate,
        terminateDate: opts.terminateDate,
      });
    } catch (e) {
      throw new UnsupportedPayrollCase(e instanceof Error ? e.message : "Unsupported salary period.");
    }
    // Salaried: no forced clocking — timesheet entries are ignored for ordinary salary.
    const gross = period.amountCents;
    const tax = mulBps(gross, pack.withholdingBps);
    const superCents = mulBps(gross, pack.superBps);
    const lines: PayLine[] = [
      {
        code: "salaried_period",
        label: `Salaried ${opts.payFrequency} (${period.explanation}; ${pack.status === "pending_review" ? "provisional" : pack.status})`,
        kind: "earning",
        amountCents: gross,
      },
    ];
    if (tax) lines.push({ code: "withholding_synthetic", label: "Withholding (synthetic flat rate — not ATO-calculated)", kind: "tax", amountCents: -tax });
    if (superCents) lines.push({ code: "super_synthetic", label: "Super guarantee (synthetic — not paid or reported by this file)", kind: "super", amountCents: superCents });
    return {
      lines,
      grossCents: gross,
      taxCents: tax,
      superCents,
      netCents: gross - tax,
      payableMinutes: 0,
      forcesSynthetic: packForcesSyntheticPayRun(pack.status),
    };
  }

  const hourly = opts.hourlyRateCents ?? pack.baseHourlyCents;
  return calculateHourlyPay(entries, pack, hourly, opts.employmentCategory);
}

export const SYNTHETIC_RULE_PACK: RulePack = {
  id: "synthetic_au_demo_v1",
  label: "Synthetic demo rule pack v1 (not an award, not reviewed for live use)",
  status: "synthetic",
  effectiveFrom: "2026-01-01",
  currency: "AUD",
  baseHourlyCents: 3200,
  penaltyBpsByWeekday: [10_000, 10_000, 10_000, 10_000, 10_000, 12_500, 15_000],
  weeklyOrdinaryMinutes: 2280,
  overtimeMultiplierBps: 15_000,
  withholdingBps: 1500,
  superBps: 1200,
  provenance: "Invented for product demonstration. No Fair Work/ATO source. See docs/PAYROLL_COMPLIANCE_REGISTER.md.",
};

export { packForcesSyntheticPayRun };
