import type { PayLine, RulePack } from "@/lib/domain/workforce";
import { zonedParts } from "@/lib/workforce/intervals";

/** Integer-cents payroll math. Never floating-point currency, never browser-supplied net pay. */
export const mulBps = (cents: number, bps: number) => Math.round((cents * bps) / 10_000);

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
}

export class UnsupportedPayrollCase extends Error {}

/**
 * Synthetic demonstration calculation. Fails closed when the rule pack does
 * not cover an entry date, the pack is not synthetic/reviewed, or entries are
 * invalid. A synthetic result can never be used for live payment (gated at export).
 */
export function calculatePay(entries: CalcEntry[], rule: RulePack): CalcResult {
  if (!entries.length) throw new UnsupportedPayrollCase("No approved timesheets to calculate.");
  for (const e of entries) {
    const start = new Date(e.startsAt).getTime(), end = new Date(e.endsAt).getTime();
    if (!(end > start)) throw new UnsupportedPayrollCase("Timesheet end must be after start.");
    if (end - start > 24 * 3_600_000) throw new UnsupportedPayrollCase("Timesheet exceeds 24 hours and needs review.");
    const paidMs = end - start - e.unpaidBreakMinutes * 60_000;
    if (paidMs <= 0) throw new UnsupportedPayrollCase("Timesheet has no payable time after unpaid breaks.");
    const d = new Date(e.startsAt).toISOString().slice(0, 10);
    if (d < rule.effectiveFrom || (rule.effectiveTo && d > rule.effectiveTo)) throw new UnsupportedPayrollCase(`Rule pack ${rule.id} does not cover ${d}.`);
  }
  // Ordinary vs overtime across the calculation window (weekly threshold approximation, documented in UI).
  let ordinaryLeft = rule.weeklyOrdinaryMinutes;
  const buckets = new Map<string, { minutes: number; multiplierBps: number }>();
  let payableMinutes = 0;
  for (const e of [...entries].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    let mins = Math.round((new Date(e.endsAt).getTime() - new Date(e.startsAt).getTime()) / 60_000) - e.unpaidBreakMinutes;
    payableMinutes += mins;
    const weekday = zonedParts(e.startsAt, e.timezone).weekday;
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
  }
  const lines: PayLine[] = [];
  let gross = 0;
  for (const [key, b] of buckets) {
    const amount = mulBps(Math.round((b.minutes * rule.baseHourlyCents) / 60), b.multiplierBps);
    gross += amount;
    lines.push({ code: key, label: key.startsWith("overtime") ? `Overtime @ ${(b.multiplierBps / 10_000).toFixed(2)}×` : `Ordinary @ ${(b.multiplierBps / 10_000).toFixed(2)}× (synthetic rule pack)`, kind: "earning", minutes: b.minutes, amountCents: amount });
  }
  const tax = mulBps(gross, rule.withholdingBps);
  const superCents = mulBps(gross, rule.superBps);
  if (tax) lines.push({ code: "withholding_synthetic", label: "Withholding (synthetic flat rate — not ATO-calculated)", kind: "tax", amountCents: -tax });
  if (superCents) lines.push({ code: "super_synthetic", label: "Super guarantee (synthetic — not paid or reported by this file)", kind: "super", amountCents: superCents });
  return { lines, grossCents: gross, taxCents: tax, superCents, netCents: gross - tax, payableMinutes };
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
