import "server-only";
import type { IdentityDocumentKind, IdentityVerificationProvider, ProviderCheckResult } from "@/server/verification/providers";

const API = "https://verification.didit.me/v3";

export interface DiditConfig {
  apiKey: string;
  workflowId: string;
  webhookSecret: string;
}

interface DiditSession {
  sessionId: string;
  status: string;
  url?: string;
  vendorData?: string;
}

/**
 * Didit hosts document capture, selfie comparison and liveness.
 * A created session is never a pass. Only Didit status `Approved` is a pass.
 */
export function createDiditProvider(config: DiditConfig): IdentityVerificationProvider {
  return {
    id: "didit",
    capabilities() {
      return {
        configured: true,
        documents: [],
        mobileCapture: true,
        missing: [],
        blocker: "",
      };
    },
    async startCheck(input) {
      const created = await createDiditSession(config, input);
      if (!created.ok) return created.result;
      if (!created.session.url) {
        return { status: "unavailable", providerRef: created.session.sessionId, reason: "Didit did not return a capture link. The check was not started." };
      }
      return { status: "pending", providerRef: created.session.sessionId, hostedUrl: created.session.url };
    },
    async handleCallback(payload) {
      const sessionId = diditSessionIdFromPayload(payload);
      if (!sessionId) return { status: "unavailable", reason: "Didit did not include a session id." };
      return refreshDiditSession(config, sessionId);
    },
  };
}

export async function resumeDiditSession(
  config: DiditConfig,
  sessionId: string,
  input: {
    userId: string;
    email: string;
    country?: string;
    documentKind?: IdentityDocumentKind;
    redirectUri?: string;
  },
): Promise<ProviderCheckResult> {
  const current = await refreshDiditSession(config, sessionId);
  if (current.status !== "pending") return current;
  const resumed = await createDiditSession(config, input);
  if (!resumed.ok) return resumed.result;
  if (!resumed.session.url) {
    return { status: "unavailable", providerRef: sessionId, reason: "Didit did not return a capture link. The existing check was left unchanged." };
  }
  return { status: "pending", providerRef: resumed.session.sessionId, hostedUrl: resumed.session.url };
}

export async function refreshDiditSession(config: DiditConfig, sessionId: string): Promise<ProviderCheckResult & { vendorData?: string }> {
  const loaded = await diditRequest(config, `/session/${encodeURIComponent(sessionId)}/decision/`, { method: "GET" });
  if (!loaded.ok) return loaded.result;
  return { ...mapDiditStatus(loaded.session.status, loaded.session.sessionId), vendorData: loaded.session.vendorData };
}

export function mapDiditStatus(status: string, sessionId: string): ProviderCheckResult {
  const normalised = status.trim().toLowerCase();
  if (normalised === "approved") return { status: "passed", providerRef: sessionId };
  if (normalised === "declined" || normalised === "abandoned" || normalised === "expired" || normalised === "kyc expired") {
    return { status: "failed", providerRef: sessionId, reason: `Didit returned ${status}. You can retry with a supported document.` };
  }
  return { status: "pending", providerRef: sessionId };
}

export function diditSessionIdFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as { session_id?: unknown; decision?: { session_id?: unknown } };
  const id = typeof body.session_id === "string" ? body.session_id : typeof body.decision?.session_id === "string" ? body.decision.session_id : null;
  return id && isDiditSessionId(id) ? id : null;
}

export function diditWebhookEnvironment(payload: unknown): "sandbox" | "live" | null {
  if (!payload || typeof payload !== "object") return null;
  const environment = (payload as { environment?: unknown }).environment;
  return environment === "sandbox" || environment === "live" ? environment : null;
}

async function createDiditSession(
  config: DiditConfig,
  input: {
    userId: string;
    email: string;
    country?: string;
    documentKind?: IdentityDocumentKind;
    redirectUri?: string;
  },
): Promise<{ ok: true; session: DiditSession } | { ok: false; result: ProviderCheckResult }> {
  const documentType = expectedDocumentType(input.documentKind);
  return diditRequest(config, "/session/", {
    method: "POST",
    body: JSON.stringify({
      workflow_id: config.workflowId,
      vendor_data: input.userId,
      callback: input.redirectUri,
      callback_method: "both",
      language: "en",
      contact_details: input.email ? { email: input.email, email_lang: "en", send_notification_emails: false } : undefined,
      expected_details: expectedDetails(input.country, documentType),
      metadata: {
        country: input.country ?? null,
        documentKind: input.documentKind ?? null,
      },
    }),
  });
}

function expectedDocumentType(kind?: IdentityDocumentKind): "P" | "DL" | "ID" | undefined {
  if (kind === "passport") return "P";
  if (kind === "drivers_licence") return "DL";
  if (kind === "government_photo_id") return "ID";
  return undefined;
}

const DIDIT_COUNTRY: Record<string, string> = {
  AU: "AUS",
  NZ: "NZL",
  GB: "GBR",
  US: "USA",
  CA: "CAN",
  IE: "IRL",
  IN: "IND",
  PH: "PHL",
  SG: "SGP",
};

function expectedDetails(country: string | undefined, documentType: "P" | "DL" | "ID" | undefined) {
  const idCountry = country ? DIDIT_COUNTRY[country] : undefined;
  if (!idCountry && !documentType) return undefined;
  return {
    ...(idCountry ? { id_country: idCountry } : {}),
    ...(documentType ? { expected_document_types: [documentType] } : {}),
  };
}

async function diditRequest(
  config: DiditConfig,
  path: string,
  init: { method: string; body?: string },
): Promise<{ ok: true; session: DiditSession } | { ok: false; result: ProviderCheckResult }> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: init.method,
      headers: {
        "x-api-key": config.apiKey,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { ok: false, result: { status: "unavailable", reason: "Didit could not be reached. Nothing was verified." } };
  }
  const body = (await response.json().catch(() => null)) as DiditBody | null;
  if (!response.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : undefined;
    return { ok: false, result: { status: "unavailable", reason: detail ? `Didit refused the request: ${detail}` : "Didit refused the request. Nothing was verified." } };
  }
  const session = readSession(body);
  if (!session) return { ok: false, result: { status: "unavailable", reason: "Didit returned a response Matchbase could not read. Nothing was verified." } };
  return { ok: true, session };
}

interface DiditBody {
  session_id?: string;
  status?: string;
  url?: string;
  session_url?: string;
  vendor_data?: string;
  detail?: string;
}

function readSession(body: DiditBody | null): DiditSession | null {
  const sessionId = body?.session_id;
  if (!sessionId || !isDiditSessionId(sessionId)) return null;
  return {
    sessionId,
    status: body?.status ?? "",
    url: body?.url ?? body?.session_url,
    vendorData: body?.vendor_data,
  };
}

function isDiditSessionId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
