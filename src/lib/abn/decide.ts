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
  /**
   * True when a *verified* organisation already holds this ABN.
   * Does not block account creation; blocks exclusive ownership and publishing.
   */
  abnHeldByVerifiedOrg: boolean;
  now: Date;
}

export type DecideOutcome =
  | { ok: true; /** Never set at signup — ABN is exclusive only after business_verified. */ abn?: undefined; legalName?: string; verification: OrganisationVerification; createClaim: boolean }
  | { ok: false; field: "abn" | "abnDecision"; error: string };

/** The subset of a lookup the signup screen shows. */
export function toCheckView(lookup: AbnLookup, typed: { organisation: string; tradingName?: string }): AbnCheckView {
  const rawRecord = "record" in lookup ? lookup.record : undefined;
  const match = lookup.result === "active" && rawRecord ? matchNames(typed, rawRecord) : { kind: "none" as const };
  // Below the name-match threshold: don't send ABR entity details to the browser.
  const record = lookup.result === "active" && match.kind !== "none" ? rawRecord : lookup.result === "inactive" ? rawRecord : undefined;
  return {
    abn: lookupAbn(lookup),
    result: lookup.result,
    record,
    match,
    unavailableReason: lookup.result === "unavailable" ? lookup.reason : undefined,
    checkedFor: { abn: lookupAbn(lookup), organisation: typed.organisation, tradingName: typed.tradingName ?? "" },
  };
}

export const VERIFIED_ABN_HELD_REASON =
  "A verified organisation already represents this ABN. You can explore Matchbase and request access from that organisation's administrators, or submit authority evidence for review. Your registration does not reserve or take over the company profile.";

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
 * Turns an ABN check plus the person's choice into the workspace's starting
 * legitimacy. It never returns `business_verified` and never assigns exclusive ABN ownership.
 */
export function decideVerification(input: DecideInput): DecideOutcome {
  const { lookup, typed, decision, chosenName, abnHeldByVerifiedOrg, now } = input;
  if (lookup.result === "format_invalid") {
    return { ok: false, field: "abn", error: "That isn't a valid ABN. Check the digits and try again." };
  }
  const checkedAbn = lookupAbn(lookup);
  const base = {
    checkedAt: now.toISOString(),
    checkedAbn,
    abr: abrSummary(lookup),
    identityCheck: { status: "not_started" as const },
    authorityCheck: { status: "not_started" as const },
  };
  const fromAbr = lookup.result === "active" || lookup.result === "inactive";

  // Scenario C: verified org already exists — allow a personal workspace + pending claim, no exclusive rights.
  if (abnHeldByVerifiedOrg) {
    return {
      ok: true,
      legalName: fromAbr ? lookup.record.legalName : undefined,
      createClaim: true,
      verification: {
        ...base,
        status: "pending_review",
        source: fromAbr ? "abr" : "manual",
        reason: VERIFIED_ABN_HELD_REASON,
        authorityCheck: { status: "manual_review", method: "existing_verified_org", updatedAt: now.toISOString() },
      },
    };
  }

  if (lookup.result === "inactive") {
    return {
      ok: true,
      legalName: lookup.record.legalName,
      createClaim: false,
      verification: {
        ...base,
        status: "restricted",
        source: "abr",
        reason: `This ABN is ${lookup.record.abnStatus.toLowerCase()} on the Australian Business Register.`,
      },
    };
  }

  if (!decision) {
    return { ok: false, field: "abnDecision", error: "Confirm this is your organisation, or ask us to review it by hand." };
  }

  if (decision === "review") {
    const active = lookup.result === "active";
    return {
      ok: true,
      legalName: active ? lookup.record.legalName : undefined,
      createClaim: true,
      verification: {
        ...base,
        status: "pending_review",
        source: active ? "abr" : "manual",
        reason: active
          ? "Name didn't match or wasn't confirmed; waiting for review."
          : lookup.result === "not_found"
            ? "ABN not found on the ABR; waiting for review."
            : "ABR unavailable at signup; waiting for review.",
        authorityCheck: { status: "manual_review", updatedAt: now.toISOString() },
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
  // Scenario A/B: ABR confirm creates a non-exclusive claim + abn_validated workspace.
  // Exclusive Organisation.abn is assigned only when authority verification passes.
  return {
    ok: true,
    legalName: lookup.record.legalName,
    createClaim: true,
    verification: {
      ...base,
      status: "abn_validated",
      source: "abr",
      confirmedName: chosenName,
      matchKind: match.kind,
      authorityCheck: { status: "pending", method: "awaiting_authority_evidence", updatedAt: now.toISOString() },
      reason: "ABN confirmed with the ABR. Authority to represent this business is still pending — this does not reserve the company profile.",
    },
  };
}
