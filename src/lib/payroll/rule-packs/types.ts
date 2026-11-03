/**
 * Versioned native payroll rule packs — launch scope (Australia).
 *
 * CRITICAL: Provisional retail/hospitality packs are DEMO/REVIEW scaffolding only.
 * They are NOT Fair Work–verified awards. Status stays `synthetic` or `pending_review`
 * until a qualified reviewer signs docs/PAYROLL_COMPLIANCE_REGISTER.md.
 * Live pay remains gated on `status === "reviewed"`.
 */

import type { RulePack, RulePackStatus } from "@/lib/domain/workforce";

export type LaunchJurisdiction = "AU";

/** Employment categories supported at launch for ordinary/penalty calc. */
export type PayEmploymentCategory = "casual" | "part_time" | "full_time" | "salaried_weekly";

export type InstrumentStyle =
  | "synthetic_demo"
  | "general_retail_2020_provisional"
  | "hospitality_general_2020_provisional";

/**
 * Explicitly unsupported at launch (engine must fail closed):
 * - termination final pay beyond unused-leave estimate stub
 * - backpay spanning multiple pack versions without an input snapshot
 * - cross-border (non-AU) work
 */
export type UnsupportedPayrollReason =
  | "termination_final_pay_complex"
  | "backpay_multi_pack_without_snapshot"
  | "cross_border_work"
  | "unsupported_category"
  | "pack_not_effective"
  | "pack_unknown"
  | "salaried_requires_no_forced_clocking_entries_or_weekly_amount";

export interface VersionedRulePack extends RulePack {
  jurisdiction: LaunchJurisdiction;
  instrumentStyle: InstrumentStyle;
  supportedCategories: readonly PayEmploymentCategory[];
  /** Casual loading bps applied to ordinary base before weekday penalties. */
  casualLoadingBps?: number;
  /** Weekly salary cents for salaried_weekly (no forced clocking). */
  salariedWeeklyCents?: number;
}

export interface ResolvePackInput {
  packId: string;
  /** ISO date (YYYY-MM-DD) work / as-of date. */
  asOfDate: string;
}

export interface CalculatePayWithPackOptions {
  employmentCategory: PayEmploymentCategory;
  hourlyRateCents?: number;
  /** Explicit weekly salary cents — required for salaried_weekly (never infer from missing hourly). */
  salaryCentsWeekly?: number;
  /** Pay schedule frequency for salaried period amount. */
  payFrequency?: "weekly" | "fortnightly" | "monthly";
  /** Inclusive period dates YYYY-MM-DD for salaried calculation. */
  periodStart?: string;
  periodEnd?: string;
  commenceDate?: string;
  terminateDate?: string;
  /**
   * salary_and_overtime is rejected until overtime-on-salary rules are verified.
   * Pass true only when arrangement is exactly salaried (no OT).
   */
  salaryAndOvertimeRequested?: boolean;
  /** When true, only unused-leave stub is allowed — full termination calc is rejected. */
  terminationFinalPay?: boolean;
  /** True when caller attempts backpay across pack versions without a frozen snapshot. */
  backpaySpansPackVersionsWithoutSnapshot?: boolean;
  /** True when work is outside AU jurisdiction. */
  crossBorderWork?: boolean;
  /**
   * Optional unused annual leave estimate stub for termination demos (cents).
   * Full termination complexities are still rejected.
   */
  unusedLeaveEstimateCents?: number;
}

export function isLiveEligibleStatus(status: RulePackStatus): boolean {
  return status === "reviewed";
}

export function packForcesSyntheticPayRun(status: RulePackStatus): boolean {
  return status !== "reviewed";
}
