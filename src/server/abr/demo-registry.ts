import type { AbnLookup, AbrRecord } from "@/lib/abn/types";

/** Checksum-valid ABNs for local/demo signup when `ABR_GUID` is not set. */
function record(abn: string, legalName: string, extra: Partial<AbrRecord> = {}): AbrRecord {
  return {
    abn,
    legalName,
    entityType: "Australian Private Company",
    abnStatus: "Active",
    businessNames: [],
    ...extra,
  };
}

/**
 * In-memory ABR stand-in for demo/dev. Mirrors the fixtures used in unit tests
 * plus Down Under Korea so employer signup works without a live GUID.
 */
export const DEMO_ABR_REGISTRY: Record<string, AbnLookup> = {
  "51000000761": {
    result: "active",
    record: record("51000000761", "OFFICEWORKS LTD", { entityType: "Australian Public Company" }),
  },
  "62000000530": {
    result: "active",
    record: record("62000000530", "J & K HOLDINGS PTY LTD", { businessNames: ["BEAN STREET CAFE", "BEAN STREET CATERING"] }),
  },
  "73000000250": {
    result: "active",
    record: record("73000000250", "CITIZEN, JANE", { entityType: "Individual/Sole Trader" }),
  },
  "73000000282": {
    result: "inactive",
    record: record("73000000282", "OLD SHOP PTY LTD", { abnStatus: "Cancelled" }),
  },
  "84000000051": { result: "not_found", abn: "84000000051" },
  "84000000083": { result: "unavailable", abn: "84000000083", reason: "timeout" },
  "53000000770": { result: "active", record: record("53000000770", "HARBOUR GROUP PTY LTD") },
  "53000000851": { result: "active", record: record("53000000851", "TEST ORG PTY LTD", { businessNames: ["OLIVE GOODS"] }) },
  // Down Under Kpop / Down Under Korea — live ABN, used in local onboarding demos.
  "17697291642": {
    result: "active",
    record: record("17697291642", "DOWN UNDER KOREA PTY LTD", {
      businessNames: ["DOWN UNDER KPOP"],
      entityType: "Australian Private Company",
    }),
  },
  // Real Officeworks ABN (checksum-valid) for sanity checks against the public ABR.
  "51824753556": {
    result: "active",
    record: record("51824753556", "OFFICEWORKS LTD", { entityType: "Australian Public Company" }),
  },
};
