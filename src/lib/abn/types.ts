import type { NameMatch } from "./name-match";

export interface AbrRecord {
  abn: string;
  legalName: string;
  entityType: string;
  /** As reported by the ABR, e.g. "Active" or "Cancelled". */
  abnStatus: string;
  businessNames: string[];
  /** Present only when the ABR returned it. */
  gst?: string;
  registeredFrom?: string;
}

/** The outcome of checking an ABN. Only "active" comes from a successful registry answer. */
export type AbnLookup =
  | { result: "format_invalid"; abn: string }
  | { result: "active"; record: AbrRecord }
  | { result: "inactive"; record: AbrRecord }
  | { result: "not_found"; abn: string }
  | { result: "unavailable"; abn: string; reason: "not_configured" | "timeout" | "error" };

export type AbnLookupResult = AbnLookup["result"];

/** What the signup screen is allowed to see: no GUID, no raw ABR payload. */
export interface AbnCheckView {
  abn: string;
  result: AbnLookupResult;
  record?: AbrRecord;
  match: NameMatch;
  /** Another Matchbase organisation already holds this ABN. */
  heldElsewhere?: boolean;
  /** Present when result is unavailable — never exposes the ABR GUID. */
  unavailableReason?: "not_configured" | "timeout" | "error";
  /** The typed values this result was produced for, so the form can tell when it's out of date. */
  checkedFor: { abn: string; organisation: string; tradingName: string };
}
