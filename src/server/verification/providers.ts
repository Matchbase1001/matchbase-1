/**
 * Modular verification provider interfaces.
 *
 * Production: wire a reputable identity / business-authority provider and set
 * credentials via env. Demo/dev: leave unconfigured — checks stay pending /
 * manual_review. Never fabricate a successful production verification.
 */

export type ProviderCheckResult =
  | { status: "pending"; providerRef?: string }
  | { status: "passed"; providerRef: string }
  | { status: "failed"; providerRef?: string; reason: string }
  | { status: "unavailable"; reason: string };

export interface IdentityVerificationProvider {
  readonly id: string;
  /**
   * What this provider can actually run. An empty document list means nothing
   * may be offered as a supported ID. Browser code cannot read a passport NFC chip;
   * NFC is only available when a provider mobile capture session is configured.
   */
  capabilities(): {
    configured: boolean;
    documents: { country: string; kind: "passport" | "drivers_licence" | "government_photo_id"; nfc: boolean }[];
    mobileCapture: boolean;
    blocker: string;
  };
  startCheck(input: { userId: string; fullName: string; email: string; country?: string }): Promise<ProviderCheckResult>;
  handleCallback(payload: unknown, signature: string | null): Promise<ProviderCheckResult>;
}

export interface AuthorityVerificationProvider {
  readonly id: string;
  startCheck(input: {
    orgId: string;
    userId: string;
    checkedAbn: string;
    organisationName: string;
  }): Promise<ProviderCheckResult>;
  handleCallback(payload: unknown, signature: string | null): Promise<ProviderCheckResult>;
}

/** Default: no live provider — authority requires staff review. */
export const manualAuthorityProvider: AuthorityVerificationProvider = {
  id: "manual_review",
  async startCheck() {
    return { status: "pending", providerRef: "manual" };
  },
  async handleCallback() {
    return { status: "unavailable", reason: "Manual review provider does not accept automated callbacks." };
  },
};

export const manualIdentityProvider: IdentityVerificationProvider = {
  id: "manual_review",
  capabilities() {
    return {
      configured: false,
      documents: [],
      mobileCapture: false,
      blocker:
        "No identity provider is connected. A government photo ID check needs a contracted provider, a server-side secret, and that provider’s own capture flow. Passport NFC is read by a provider mobile SDK, not by this website. A pending manual review is not a pass.",
    };
  },
  async startCheck() {
    return { status: "pending", providerRef: "manual" };
  },
  async handleCallback() {
    return { status: "unavailable", reason: "Manual review provider does not accept automated callbacks." };
  },
};

export function getIdentityProvider(): IdentityVerificationProvider {
  // Future: if (env.integrations.identityProvider) return createLiveProvider(...)
  return manualIdentityProvider;
}

export function getAuthorityProvider(): AuthorityVerificationProvider {
  return manualAuthorityProvider;
}
