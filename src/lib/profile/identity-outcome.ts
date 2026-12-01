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

const NOT_CONNECTED = "No identity provider is connected. This check cannot start, and it is not a verification.";

/** A live provider pass is the only result that can award an identity badge. */
export function identityOutcome(
  providerId: string,
  result: { status: "pending" | "passed" | "failed" | "unavailable"; reason?: string },
): { status: "unavailable" | "processing" | "verified" | "unsuccessful"; note: string; awardBadge: boolean } {
  if (providerId === "manual_review" || providerId === "none") {
    return { status: "unavailable", note: result.reason?.trim() || NOT_CONNECTED, awardBadge: false };
  }
  if (result.status === "unavailable") {
    return { status: "unavailable", note: result.reason?.trim() || "The identity provider could not be reached. Nothing was verified.", awardBadge: false };
  }
  if (result.status === "pending") {
    return { status: "processing", note: "The identity provider is still processing this check.", awardBadge: false };
  }
  if (result.status === "passed") {
    return { status: "verified", note: "The identity provider confirmed this check. Identity documents and biometric images are not shown on the profile.", awardBadge: true };
  }
  return { status: "unsuccessful", note: result.reason?.trim() || "The identity provider could not confirm this check.", awardBadge: false };
}

export function identityIsVerified(record?: { status?: string; providerId?: string } | null) {
  return record?.status === "verified" && !!record.providerId && record.providerId !== "manual_review";
}
