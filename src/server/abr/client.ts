import "server-only";
import { env } from "@/config/env";
import { abnChecksumValid, normaliseAbn } from "@/lib/abn/format";
import type { AbnLookup } from "@/lib/abn/types";
import { DEMO_ABR_REGISTRY } from "@/server/abr/demo-registry";

/** Looks up a checksum-valid ABN. Implementations never throw: failures become "unavailable". */
export interface AbrClient {
  lookup(abn: string): Promise<AbnLookup>;
}

const ENDPOINT = "https://abr.business.gov.au/json/AbnDetails.aspx";
const TIMEOUT_MS = 5000;

function createDemoAbrClient(): AbrClient {
  return {
    async lookup(abn) {
      return DEMO_ABR_REGISTRY[abn] ?? { result: "not_found", abn };
    },
  };
}

function demoAbrFallbackAllowed() {
  return !env.ABR_GUID && (env.APP_DATA_MODE === "demo" || env.NODE_ENV === "development" || env.NODE_ENV === "test");
}

interface AbrJson {
  Abn?: string;
  AbnStatus?: string;
  EntityName?: string;
  EntityTypeName?: string;
  BusinessName?: string[] | null;
  Gst?: string | null;
  AbnStatusEffectiveFrom?: string | null;
  Message?: string;
}

/** Parses the JSONP body (`callback({...})`) returned by AbnDetails.aspx. */
export function parseAbrResponse(abn: string, body: string): AbnLookup {
  const start = body.indexOf("(");
  const end = body.lastIndexOf(")");
  let data: AbrJson;
  try {
    data = JSON.parse(start >= 0 && end > start ? body.slice(start + 1, end) : body) as AbrJson;
  } catch {
    return { result: "unavailable", abn, reason: "error" };
  }
  const message = data.Message?.trim() ?? "";
  if (!data.Abn) {
    // A bad or expired GUID comes back as a message with no record; that isn't "not found".
    if (/guid|authent|not authori[sz]ed|error/i.test(message)) return { result: "unavailable", abn, reason: "error" };
    return { result: "not_found", abn };
  }
  const record = {
    abn: normaliseAbn(data.Abn),
    legalName: data.EntityName?.trim() ?? "",
    entityType: data.EntityTypeName?.trim() ?? "",
    abnStatus: data.AbnStatus?.trim() || "Unknown",
    businessNames: (data.BusinessName ?? []).map((n) => n.trim()).filter(Boolean),
    ...(data.Gst?.trim() ? { gst: data.Gst.trim() } : {}),
    ...(data.AbnStatusEffectiveFrom?.trim() ? { registeredFrom: data.AbnStatusEffectiveFrom.trim() } : {}),
  };
  return { result: record.abnStatus.toLowerCase() === "active" ? "active" : "inactive", record };
}

export function createAbrClient(guid: string | undefined, fetchImpl: typeof fetch = fetch): AbrClient {
  return {
    async lookup(abn) {
      if (!guid) {
        console.warn(
          "[abr] ABR_GUID is not set — live ABN lookup is disabled. Register a free GUID at https://abr.business.gov.au/Tools/WebServices and add ABR_GUID to .env.local.",
        );
        return { result: "unavailable", abn, reason: "not_configured" };
      }
      const url = `${ENDPOINT}?abn=${encodeURIComponent(abn)}&guid=${encodeURIComponent(guid)}&callback=c`;
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
        if (!res.ok) return { result: "unavailable", abn, reason: "error" };
        return parseAbrResponse(abn, await res.text());
      } catch (err) {
        const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        return { result: "unavailable", abn, reason: timedOut ? "timeout" : "error" };
      }
    },
  };
}

let override: AbrClient | null = null;

export function setAbrClientForTests(client: AbrClient | null) {
  override = client;
}

let demoFallbackWarned = false;

export function getAbrClient(): AbrClient {
  if (override) return override;
  if (env.ABR_GUID) return createAbrClient(env.ABR_GUID);
  if (demoAbrFallbackAllowed()) {
    if (!demoFallbackWarned) {
      demoFallbackWarned = true;
      console.warn("[abr] ABR_GUID is not set — using the demo ABR registry for local signup.");
    }
    return createDemoAbrClient();
  }
  return createAbrClient(undefined);
}

/** Checks the format locally first, so an invalid ABN never reaches the registry. */
export async function lookupAbn(raw: string, client: AbrClient = getAbrClient()): Promise<AbnLookup> {
  const abn = normaliseAbn(raw);
  if (!abnChecksumValid(abn)) return { result: "format_invalid", abn };
  return client.lookup(abn);
}
