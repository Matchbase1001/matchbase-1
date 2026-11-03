/**
 * Provisional General Retail Industry Award 2020-style ordinary/penalty structure.
 *
 * DEMO / REVIEW ONLY. Rates and multipliers are invented scaffolding pending Fair Work
 * instrument verification. status: pending_review — never use for live pay.
 * See docs/payroll-validation/ and docs/PAYROLL_COMPLIANCE_REGISTER.md.
 */

import type { VersionedRulePack } from "./types";

export const RETAIL_PROVISIONAL_V1_ID = "au_retail_provisional_v1";

export const RETAIL_PROVISIONAL_V1: VersionedRulePack = {
  id: RETAIL_PROVISIONAL_V1_ID,
  label: "AU Retail provisional v1 (GRIA 2020-style — pending Fair Work verification)",
  status: "pending_review",
  jurisdiction: "AU",
  instrumentStyle: "general_retail_2020_provisional",
  supportedCategories: ["casual", "part_time", "full_time", "salaried_weekly"],
  effectiveFrom: "2026-01-01",
  currency: "AUD",
  /** Provisional Level-1-style adult ordinary hourly (cents). Not a verified award rate. */
  baseHourlyCents: 2650,
  /** Mon–Fri 1.00×, Sat 1.25×, Sun 2.00× — provisional penalty structure. */
  penaltyBpsByWeekday: [10_000, 10_000, 10_000, 10_000, 10_000, 12_500, 20_000],
  weeklyOrdinaryMinutes: 2280, // 38h
  overtimeMultiplierBps: 15_000,
  /** 25% casual loading on ordinary base before weekday penalties. */
  casualLoadingBps: 2500,
  /** Provisional salaried weekly stub (no forced clocking). */
  salariedWeeklyCents: 100_700,
  withholdingBps: 1500,
  superBps: 1200,
  provenance:
    "Provisional GRIA 2020-style scaffolding for Matchbase demo/review. Source notes: pending Fair Work instrument verification. Not reviewed for live use.",
};
