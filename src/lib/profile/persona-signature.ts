import { createHmac, timingSafeEqual } from "node:crypto";

/** Persona signs `${timestamp}.${rawBody}` and sends `t=<unix>,v1=<hex>`. */
export function personaSignatureValid(secret: string, header: string | null, rawBody: string, now = Date.now()): boolean {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((part) => part.trim().split("=", 2))
      .filter((pair): pair is [string, string] => pair.length === 2 && pair[0].length > 0 && pair[1].length > 0),
  );
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature || !/^\d+$/.test(timestamp) || !/^[a-f0-9]+$/i.test(signature)) return false;
  const age = Math.abs(now - Number(timestamp) * 1000);
  if (age > 5 * 60 * 1000) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(signature.toLowerCase(), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
