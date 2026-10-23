import type { Organisation, Workplace } from "@/lib/domain/types";
import type { DemoState } from "./state";

/** Fictional business details for the demo organisations. The ABNs pass the checksum but aren't real registrations. */
export const DEMO_BUSINESS_DETAILS: Record<string, { abn?: string; legalName: string; workplaces: Workplace[] }> = {
  org_northwind: {
    abn: "51000000680",
    legalName: "Northwind Collective Pty Ltd",
    workplaces: [
      { id: "wp_northwind_sydney", label: "Sydney CBD" },
      { id: "wp_northwind_parramatta", label: "Parramatta" },
    ],
  },
  org_harbourline: { abn: "62000000481", legalName: "Harbourline Health Limited", workplaces: [{ id: "wp_harbourline_melbourne", label: "Melbourne clinic" }] },
  org_kestrel: { legalName: "Kestrel Logistics Ltd", workplaces: [] },
  org_brightpath: { legalName: "Brightpath Learning Inc.", workplaces: [] },
  org_atlas: { legalName: "Atlas Fieldworks LLC", workplaces: [] },
  org_hybe: {
    abn: "51824753556",
    legalName: "Hybe Collective Pty Ltd",
    workplaces: [{ id: "wp_hybe_sydney", label: "Sydney HQ" }],
  },
};

/**
 * Gives every organisation a legitimacy state. Demo organisations were checked
 * by hand (business_verified, source manual); anything else starts unverified.
 * Runs on seed and on load so saved demo data keeps working without a reseed.
 */
export function ensureOrgVerification(state: DemoState, now: Date = new Date()): DemoState {
  for (const org of state.organisations) {
    if (org.verification) continue;
    const details = org.isDemo ? DEMO_BUSINESS_DETAILS[org.id] : undefined;
    if (details) {
      org.abn ??= details.abn;
      org.legalName ??= details.legalName;
      org.workplaces ??= details.workplaces;
      org.verification = { status: "business_verified", source: "manual", checkedAt: org.createdAt, reason: "Demo organisation, verified by hand." };
    } else {
      org.workplaces ??= [];
      org.verification = { status: "unverified", source: "manual", checkedAt: now.toISOString() };
    }
  }
  return state;
}

export function needsOrgVerification(orgs: Organisation[]) {
  return orgs.some((o) => !o.verification);
}
