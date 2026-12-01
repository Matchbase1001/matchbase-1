import "server-only";
import type { IdentityVerificationProvider, ProviderCheckResult } from "@/server/verification/providers";

const API = "https://api.withpersona.com/api/v1";

export interface PersonaConfig {
  apiKey: string;
  templateId: string;
  webhookSecret: string;
}

interface PersonaInquiry {
  id: string;
  status: string;
  referenceId?: string;
  oneTimeLink?: string;
}

/**
 * Persona hosts document capture, selfie comparison and liveness.
 * This client never treats a created or completed inquiry as a pass.
 * Only the provider status `approved` is a pass. NFC is not requested.
 */
export function createPersonaProvider(config: PersonaConfig): IdentityVerificationProvider {
  return {
    id: "persona",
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
      const created = await personaRequest(config, "/inquiries", {
        method: "POST",
        body: JSON.stringify({
          data: {
            attributes: {
              "inquiry-template-id": config.templateId,
              "reference-id": input.userId,
              "redirect-uri": input.redirectUri,
              note: [input.country ? `country:${input.country}` : "", input.documentKind ? `document:${input.documentKind}` : ""].filter(Boolean).join(" "),
            },
          },
        }),
      });
      if (!created.ok) return created.result;
      const link = await personaRequest(config, `/inquiries/${created.inquiry.id}/generate-one-time-link`, { method: "POST" });
      if (!link.ok) return link.result;
      if (!link.inquiry.oneTimeLink) {
        return { status: "unavailable", providerRef: created.inquiry.id, reason: "Persona did not return a capture link. The check was not started." };
      }
      return { status: "pending", providerRef: created.inquiry.id, hostedUrl: link.inquiry.oneTimeLink };
    },
    async handleCallback(payload) {
      const inquiryId = inquiryIdFromPayload(payload);
      if (!inquiryId) return { status: "unavailable", reason: "Persona did not include an inquiry id." };
      return refreshPersonaInquiry(config, inquiryId);
    },
  };
}

export async function resumePersonaInquiry(config: PersonaConfig, inquiryId: string): Promise<ProviderCheckResult> {
  const link = await personaRequest(config, `/inquiries/${encodeURIComponent(inquiryId)}/generate-one-time-link`, { method: "POST" });
  if (!link.ok) return link.result;
  if (!link.inquiry.oneTimeLink) return { status: "unavailable", providerRef: inquiryId, reason: "Persona did not return a capture link. The existing check was left unchanged." };
  return { status: "pending", providerRef: inquiryId, hostedUrl: link.inquiry.oneTimeLink };
}

export async function refreshPersonaInquiry(config: PersonaConfig, inquiryId: string): Promise<ProviderCheckResult & { referenceId?: string }> {
  const loaded = await personaRequest(config, `/inquiries/${encodeURIComponent(inquiryId)}`, { method: "GET" });
  if (!loaded.ok) return loaded.result;
  return { ...mapPersonaStatus(loaded.inquiry.status, loaded.inquiry.id), referenceId: loaded.inquiry.referenceId };
}

function mapPersonaStatus(status: string, inquiryId: string): ProviderCheckResult {
  if (status === "approved") return { status: "passed", providerRef: inquiryId };
  if (status === "declined" || status === "failed") {
    return { status: "failed", providerRef: inquiryId, reason: `Persona returned ${status}. You can retry with a supported document.` };
  }
  if (status === "expired") return { status: "failed", providerRef: inquiryId, reason: "This identity session expired before Persona approved it." };
  return { status: "pending", providerRef: inquiryId };
}

async function personaRequest(config: PersonaConfig, path: string, init: { method: string; body?: string }): Promise<{ ok: true; inquiry: PersonaInquiry } | { ok: false; result: ProviderCheckResult }> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Key-Inflection": "kebab",
        "Persona-Version": "2023-01-05",
      },
      body: init.body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { ok: false, result: { status: "unavailable", reason: "Persona could not be reached. Nothing was verified." } };
  }
  const body = (await response.json().catch(() => null)) as PersonaBody | null;
  if (!response.ok) {
    const detail = body?.errors?.[0]?.title || body?.errors?.[0]?.detail;
    return { ok: false, result: { status: "unavailable", reason: detail ? `Persona refused the request: ${detail}` : "Persona refused the request. Nothing was verified." } };
  }
  const inquiry = readInquiry(body);
  if (!inquiry) return { ok: false, result: { status: "unavailable", reason: "Persona returned a response Matchbase could not read. Nothing was verified." } };
  return { ok: true, inquiry };
}

interface PersonaBody {
  data?: { id?: string; attributes?: { status?: string; "reference-id"?: string } };
  meta?: { "one-time-link"?: string };
  errors?: { title?: string; detail?: string }[];
}

function readInquiry(body: PersonaBody | null): PersonaInquiry | null {
  const id = body?.data?.id;
  if (!id) {
    const link = body?.meta?.["one-time-link"];
    return link ? { id: "", status: "", oneTimeLink: link } : null;
  }
  return {
    id,
    status: body?.data?.attributes?.status ?? "",
    referenceId: body?.data?.attributes?.["reference-id"],
    oneTimeLink: body?.meta?.["one-time-link"],
  };
}

function inquiryIdFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as { data?: { attributes?: { payload?: { data?: { id?: string } } } } };
  const id = data.data?.attributes?.payload?.data?.id;
  return typeof id === "string" && id.startsWith("inq_") ? id : null;
}
