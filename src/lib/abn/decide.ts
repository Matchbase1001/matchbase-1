import type { OrganisationVerification } from "@/lib/domain/types";
import { matchNames, officialNames } from "./name-match";
import type { AbnCheckView, AbnLookup, AbrRecord } from "./types";

export type AbnDecision = "confirm" | "review";

export interface DecideInput {
  lookup: AbnLookup;
  typed: { organisation: string; tradingName?: string };
  decision?: AbnDecision;
  /** The official name the person picked as theirs when confirming. */
  chosenName?: string;
  abnHeldByOtherOrg: boolean;
  now: Date;
}

export type DecideOutcome =
  | { ok: true; abn?: string; legalName?: string; verification: OrganisationVerification }
  | { ok: false; field: "abn" | "abnDecision"; error: string };

/** The subset of a lookup the signup screen shows. */
export function toCheckView(lookup: AbnLookup, typed: { organisation: string; tradingName?: string }): AbnCheckView {
  const record = "record" in lookup ? lookup.record : undefined;
  return {
    abn: lookupAbn(lookup),
    result: lookup.result,
    record,
    match: lookup.result === "active" ? matchNames(typed, lookup.record) : { kind: "none" },
    checkedFor: { abn: lookupAbn(lookup), organisation: typed.organisation, tradingName: typed.tradingName ?? "" },
  };
}

export const DUPLICATE_ABN_REASON = "This ABN is already used by another organisation on Matchbase.";

function lookupAbn(lookup: AbnLookup) {
  return "record" in lookup ? lookup.record.abn : lookup.abn;
}

function abrSummary(lookup: AbnLookup): OrganisationVerification["abr"] {
  if (lookup.result === "format_invalid") return undefined;
  if (lookup.result === "active" || lookup.result === "inactive") {
    const r: AbrRecord = lookup.record;
    return { result: lookup.result, legalName: r.legalName, entityType: r.entityType, abnStatus: r.abnStatus, businessNames: r.businessNames };
  }
  return { result: lookup.result };
}

/**
 * Turns an ABN check plus the person's choice into the organisation's starting
 * legitimacy. It never returns `business_verified`.
 */
export function decideVerification(input: DecideInput): DecideOutcome {
  const { lookup, typed, decision, chosenName, abnHeldByOtherOrg, now } = input;
  if (lookup.result === "format_invalid") {
    return { ok: false, field: "abn", error: "That isn't a valid ABN. Check the digits and try again." };
  }
  const checkedAbn = lookupAbn(lookup);
  const base = { checkedAt: now.toISOString(), checkedAbn, abr: abrSummary(lookup) };
  const fromAbr = lookup.result === "active" || lookup.result === "inactive";

  if (abnHeldByOtherOrg) {
    return { ok: true, verification: { ...base, status: "restricted", source: fromAbr ? "abr" : "manual", reason: DUPLICATE_ABN_REASON } };
  }

  if (lookup.result === "inactive") {
    return {
      ok: true,
      abn: checkedAbn,
      legalName: lookup.record.legalName,
      verification: { ...base, status: "restricted", source: "abr", reason: `This ABN is ${lookup.record.abnStatus.toLowerCase()} on the Australian Business Register.` },
    };
  }

  if (!decision) {
    return { ok: false, field: "abnDecision", error: "Confirm this is your organisation, or ask us to review it by hand." };
  }

  if (decision === "review") {
    const active = lookup.result === "active";
    return {
      ok: true,
      abn: active ? checkedAbn : undefined,
      legalName: active ? lookup.record.legalName : undefined,
      verification: {
        ...base,
        status: "pending_review",
        source: active ? "abr" : "manual",
        reason: active ? "Name didn't match or wasn't confirmed; waiting for review." : lookup.result === "not_found" ? "ABN not found on the ABR; waiting for review." : "ABR unavailable at signup; waiting for review.",
      },
    };
  }

  if (lookup.result === "not_found") {
    return { ok: false, field: "abn", error: "We couldn't find this ABN on the Australian Business Register. Check the number, or ask us to review it by hand." };
  }
  if (lookup.result === "unavailable") {
    return { ok: false, field: "abnDecision", error: "We couldn't check your ABN just now. Try again, or continue and we'll review it by hand." };
  }

  const match = matchNames(typed, lookup.record);
  if (match.kind === "none") {
    return {
      ok: false,
      field: "abnDecision",
      error: "The name you entered doesn't match the record for this ABN. Edit your organisation name or ABN, or ask us to review it by hand.",
    };
  }
  const names = officialNames(lookup.record);
  if (!chosenName || !names.includes(chosenName)) {
    return { ok: false, field: "abnDecision", error: "Choose which of the registered names is yours." };
  }
  return {
    ok: true,
    abn: checkedAbn,
    legalName: lookup.record.legalName,
    verification: { ...base, status: "abn_validated", source: "abr", confirmedName: chosenName, matchKind: match.kind },
  };
}
