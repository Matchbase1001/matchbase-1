/**
 * Provisional Hospitality Industry (General) Award 2020-style ordinary/penalty structure.
 *
 * DEMO / REVIEW ONLY. Rates and multipliers are invented scaffolding pending Fair Work
 * instrument verification. status: pending_review — never use for live pay.
 * See docs/payroll-validation/ and docs/PAYROLL_COMPLIANCE_REGISTER.md.
 */

import type { VersionedRulePack } from "./types";

export const HOSPITALITY_PROVISIONAL_V1_ID = "au_hospitality_provisional_v1";

export const HOSPITALITY_PROVISIONAL_V1: VersionedRulePack = {
  id: HOSPITALITY_PROVISIONAL_V1_ID,
  label: "AU Hospitality provisional v1 (HIGA 2020-style — pending Fair Work verification)",
  status: "pending_review",
  jurisdiction: "AU",
  instrumentStyle: "hospitality_general_2020_provisional",
  supportedCategories: ["casual", "part_time", "full_time", "salaried_weekly"],
  effectiveFrom: "2026-01-01",
  currency: "AUD",
  /** Provisional introductory-level adult ordinary hourly (cents). Not a verified award rate. */
  baseHourlyCents: 2550,
  /** Mon–Fri 1.00×, Sat 1.25×, Sun 1.50× — provisional penalty structure. */
  penaltyBpsByWeekday: [10_000, 10_000, 10_000, 10_000, 10_000, 12_500, 15_000],
  weeklyOrdinaryMinutes: 2280, // 38h
  overtimeMultiplierBps: 15_000,
  /** 25% casual loading on ordinary base before weekday penalties. */
  casualLoadingBps: 2500,
  salariedWeeklyCents: 96_900,
  withholdingBps: 1500,
  superBps: 1200,
  provenance:
    "Provisional HIGA 2020-style scaffolding for Matchbase demo/review. Source notes: pending Fair Work instrument verification. Not reviewed for live use.",
};
