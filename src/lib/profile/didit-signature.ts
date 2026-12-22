import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Didit X-Signature-V2: HMAC-SHA256 over canonical JSON
 * (shorten whole-valued floats, sort keys, compact, Unicode preserved).
 */
export function diditSignatureV2Valid(
  secret: string,
  signature: string | null,
  timestampHeader: string | null,
  rawBody: string,
  now = Date.now(),
): boolean {
  if (!secret || !signature || !timestampHeader || !/^\d+$/.test(timestampHeader)) return false;
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp) || Math.abs(Math.floor(now / 1000) - timestamp) > 300) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return false;
  }
  const canonical = JSON.stringify(sortKeys(shortenFloats(parsed)));
  const expected = createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
  return signaturesMatch(expected, signature);
}

export function diditWebhookSignatureValid(input: {
  secret: string;
  rawBody: string;
  timestamp: string | null;
  signatureV2: string | null;
  now?: number;
}): boolean {
  return diditSignatureV2Valid(input.secret, input.signatureV2, input.timestamp, input.rawBody, input.now);
}

function shortenFloats(data: unknown): unknown {
  if (Array.isArray(data)) return data.map(shortenFloats);
  if (data !== null && typeof data === "object") {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, shortenFloats(value)]));
  }
  if (typeof data === "number" && !Number.isInteger(data) && data % 1 === 0) return Math.trunc(data);
  return data;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeys((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}

function signaturesMatch(expected: string, actual: string): boolean {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(actual.trim().toLowerCase(), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
