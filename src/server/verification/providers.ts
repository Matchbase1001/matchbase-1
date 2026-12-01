import { env } from "@/config/env";
import { createPersonaProvider } from "@/server/verification/persona";

/**
 * Modular verification provider interfaces.
 *
 * Production: wire a reputable identity / business-authority provider and set
 * credentials via env. Demo/dev: leave unconfigured — checks stay pending /
 * manual_review. Never fabricate a successful production verification.
 */

export type ProviderCheckResult =
  | { status: "pending"; providerRef?: string; hostedUrl?: string }
  | { status: "passed"; providerRef: string }
  | { status: "failed"; providerRef?: string; reason: string }
  | { status: "unavailable"; reason: string; providerRef?: string };

export type IdentityDocumentKind = "passport" | "drivers_licence" | "government_photo_id";

export interface IdentityVerificationProvider {
  readonly id: string;
  /**
   * What this provider can actually run. An empty document list means nothing
   * may be offered as a supported ID. Document photos and selfies stay in the
   * provider's hosted flow. Passport NFC is out of scope.
   */
  capabilities(): {
    configured: boolean;
    documents: { country: string; kind: IdentityDocumentKind; nfc: boolean }[];
    mobileCapture: boolean;
    blocker: string;
    missing: string[];
  };
  startCheck(input: {
    userId: string;
    fullName: string;
    email: string;
    country?: string;
    documentKind?: IdentityDocumentKind;
    redirectUri?: string;
  }): Promise<ProviderCheckResult>;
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
      missing: ["IDENTITY_PROVIDER", "PERSONA_API_KEY", "PERSONA_TEMPLATE_ID", "PERSONA_WEBHOOK_SECRET"],
      blocker:
        "No identity provider is connected. Matchbase does not photograph identity documents or run its own face check. A government photo ID check needs a contracted provider and that provider’s hosted capture. Passport NFC is out of scope. A pending manual review is not a pass.",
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
  if (env.IDENTITY_PROVIDER !== "persona") return manualIdentityProvider;
  const missing = [
    env.PERSONA_API_KEY ? "" : "PERSONA_API_KEY",
    env.PERSONA_TEMPLATE_ID ? "" : "PERSONA_TEMPLATE_ID",
    env.PERSONA_WEBHOOK_SECRET ? "" : "PERSONA_WEBHOOK_SECRET",
  ].filter(Boolean);
  if (missing.length || !env.PERSONA_API_KEY || !env.PERSONA_TEMPLATE_ID || !env.PERSONA_WEBHOOK_SECRET) {
    return {
      id: "persona",
      capabilities: () => ({
        configured: false,
        documents: [],
        mobileCapture: false,
        missing,
        blocker: `Persona is selected, but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set. Capture cannot start, and this is not a verification.`,
      }),
      async startCheck() {
        return { status: "unavailable", reason: `Persona is selected, but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set.` };
      },
      async handleCallback() {
        return { status: "unavailable", reason: "Persona credentials are incomplete, so the callback was ignored." };
      },
    };
  }
  return createPersonaProvider({ apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET });
}

export function getAuthorityProvider(): AuthorityVerificationProvider {
  return manualAuthorityProvider;
}
