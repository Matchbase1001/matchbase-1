import type { Organisation, Workplace } from "@/lib/domain/types";
import { ABN_IS_NOT_AUTHORITY } from "@/lib/verification/business";
import type { DemoState } from "./state";

/** Fictional business details for the demo organisations. The ABNs pass the checksum but aren't real registrations. */
export const DEMO_BUSINESS_DETAILS: Record<string, { abn?: string; legalName: string; workplaces: Workplace[] }> = {
  org_northwind: {
    abn: "51000000680",
    legalName: "Northwind Collective Pty Ltd",
    workplaces: [
      { id: "wp_northwind_sydney", label: "Sydney CBD", location: "Sydney, NSW", timezone: "Australia/Sydney", industry: "retail" },
      { id: "wp_northwind_parramatta", label: "Parramatta", location: "Parramatta, NSW", timezone: "Australia/Sydney", industry: "retail" },
    ],
  },
  org_harbourline: { abn: "62000000481", legalName: "Harbourline Health Limited", workplaces: [{ id: "wp_harbourline_melbourne", label: "Melbourne clinic", location: "Melbourne, VIC", timezone: "Australia/Melbourne", industry: "other" }] },
  org_kestrel: { legalName: "Kestrel Logistics Ltd", workplaces: [] },
  org_brightpath: { legalName: "Brightpath Learning Inc.", workplaces: [] },
  org_atlas: { legalName: "Atlas Fieldworks LLC", workplaces: [] },
  org_hybe: {
    abn: "17697291642",
    legalName: "DOWN UNDER KOREA PTY LTD",
    workplaces: [],
  },
};

/** Earlier demo value for Hybe. Replaced once the live ABR record was confirmed. */
const REPLACED_HYBE_ABN = "51824753556";
const REPLACED_HYBE_LEGAL_NAME = "Hybe Collective Pty Ltd";

/** Andy's employer account exists so the verification flow can be tried. Signup has checked the ABN; the business is not approved. */
const FRESH_EMPLOYER_ORG = "org_hybe";
const HAND_VERIFIED_REASON = "Demo organisation, verified by hand.";

function isAutomaticDemoVerification(org: Organisation) {
  return org.verification?.status === "business_verified" && org.verification.source === "manual" && org.verification.reason === HAND_VERIFIED_REASON;
}

/** True until Hybe looks like an account created with an ABN check, or a later review has started. */
function hybeNeedsSignupRecord(org: Organisation) {
  const verification = org.verification;
  if (!verification || isAutomaticDemoVerification(org)) return true;
  if (verification.application?.submittedAt) return false;
  if (verification.status === "pending_review" || verification.status === "restricted" || verification.status === "business_verified") return false;
  if (verification.checkedAbn === REPLACED_HYBE_ABN || verification.abr?.legalName === REPLACED_HYBE_LEGAL_NAME || org.legalName === REPLACED_HYBE_LEGAL_NAME) return true;
  return verification.status !== "abn_validated" || !verification.checkedAbn;
}

/**
 * Gives every organisation a legitimacy state. Established demo organisations
 * were checked by hand. Hybe Collective keeps the ABN check from account creation
 * and stays short of a verified business, including when older demo data had marked it verified by hand.
 * Runs on seed and on load so saved demo data keeps working without a reseed.
 */
export function ensureOrgVerification(state: DemoState, now: Date = new Date()): DemoState {
  for (const org of state.organisations) {
    const details = DEMO_BUSINESS_DETAILS[org.id];
    if (details?.workplaces.length && org.workplaces?.length) {
      for (const workplace of org.workplaces) {
        const seed = details.workplaces.find((item) => item.id === workplace.id);
        if (!seed) continue;
        workplace.location ??= seed.location;
        workplace.timezone ??= seed.timezone;
        workplace.industry ??= seed.industry;
      }
    }
    if (org.id === FRESH_EMPLOYER_ORG) {
      if (details) {
        if (!org.legalName || org.legalName === REPLACED_HYBE_LEGAL_NAME) org.legalName = details.legalName;
        // Fresh employer accounts start with no workspace so Teams asks them to create one.
        if (!org.workplaces?.length || org.workplaces.every((workplace) => workplace.id === "wp_hybe_sydney")) {
          org.workplaces = [];
        }
      }
      if (hybeNeedsSignupRecord(org) && details?.abn) {
        delete org.abn;
        const application = org.verification?.application;
        if (application && !application.submittedAt && (!application.business || application.business.abn === REPLACED_HYBE_ABN)) {
          application.business = {
            abn: details.abn,
            tradingName: application.business?.tradingName ?? "",
            address: application.business?.address ?? "",
            confirmed: true,
            lookupResult: "active",
            legalName: details.legalName,
            entityType: "Australian Private Company",
            abnStatus: "Active",
            businessNames: ["DOWN UNDER KPOP"],
          };
        }
        org.verification = {
          status: "abn_validated",
          source: "abr",
          checkedAt: org.createdAt,
          checkedAbn: details.abn,
          confirmedName: details.legalName,
          reason: ABN_IS_NOT_AUTHORITY,
          abr: {
            result: "active",
            legalName: details.legalName,
            entityType: "Australian Private Company",
            abnStatus: "Active",
            businessNames: ["DOWN UNDER KPOP"],
          },
          identityCheck: org.verification?.identityCheck ?? { status: "not_started" },
          authorityCheck: org.verification?.authorityCheck ?? { status: "pending", method: "awaiting_authority_evidence", updatedAt: org.createdAt },
          application: org.verification?.application,
        };
      }
      continue;
    }
    if (org.verification) continue;
    const seed = org.isDemo ? DEMO_BUSINESS_DETAILS[org.id] : undefined;
    if (seed) {
      org.abn ??= seed.abn;
      org.legalName ??= seed.legalName;
      org.workplaces ??= seed.workplaces;
      org.verification = { status: "business_verified", source: "manual", checkedAt: org.createdAt, reason: HAND_VERIFIED_REASON };
    } else {
      org.workplaces ??= [];
      org.verification = { status: "unverified", source: "manual", checkedAt: now.toISOString() };
    }
  }
  return state;
}

export function needsOrgVerification(orgs: Organisation[]) {
  return orgs.some((org) => !org.verification || (org.id === FRESH_EMPLOYER_ORG && hybeNeedsSignupRecord(org)));
}
