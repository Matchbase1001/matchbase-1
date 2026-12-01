export const IDENTITY_COUNTRIES = [
  { code: "AU", label: "Australia" },
  { code: "NZ", label: "New Zealand" },
  { code: "GB", label: "United Kingdom" },
  { code: "US", label: "United States" },
  { code: "CA", label: "Canada" },
  { code: "IE", label: "Ireland" },
  { code: "IN", label: "India" },
  { code: "PH", label: "Philippines" },
  { code: "SG", label: "Singapore" },
  { code: "OTHER", label: "Another country" },
] as const;

export type IdentityCountryCode = (typeof IDENTITY_COUNTRIES)[number]["code"];

/** A live provider pass is the only result that can award an identity badge. */
export function identityOutcome(
  providerId: string,
  result: { status: "pending" | "passed" | "failed" | "unavailable"; reason?: string },
): { status: "unavailable" | "verified" | "unsuccessful"; note: string; awardBadge: boolean } {
  if (providerId === "manual_review" || result.status === "pending" || result.status === "unavailable") {
    const note = result.status === "unavailable" || result.status === "failed" ? result.reason : "No identity provider is connected. This check cannot start, and it is not a verification.";
    return { status: "unavailable", note, awardBadge: false };
  }
  if (result.status === "passed") {
    return { status: "verified", note: "The identity provider confirmed this check.", awardBadge: true };
  }
  return { status: "unsuccessful", note: result.reason || "The identity provider could not confirm this check.", awardBadge: false };
}

export function identityIsVerified(record?: { status?: string; providerId?: string } | null) {
  return record?.status === "verified" && !!record.providerId && record.providerId !== "manual_review";
}
