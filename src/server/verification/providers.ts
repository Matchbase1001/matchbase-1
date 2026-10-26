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
  startCheck(input: { userId: string; fullName: string; email: string }): Promise<ProviderCheckResult>;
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
