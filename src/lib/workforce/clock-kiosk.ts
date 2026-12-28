/**
 * Clock-in tablet ("kiosk").
 *
 * A tablet at the workplace shows a QR code that changes every 30 seconds. Staff
 * scan it with the Matchbase app to clock in or out, which proves they are standing
 * in front of that tablet right now. The phone's GPS is still recorded as a second
 * check. A screenshot of the code stops working within about a minute.
 *
 * Code format: `<orgId>~<deviceId>~<step>~<sig>` where step = 30-second window and
 * sig = HMAC(server key, "orgId|deviceId|step"). The QR holds a link
 * `https://www.matchbase.com.au/clock/k?c=<code>` so a phone camera opens a page that
 * says to use the app; the app reads the `c` value.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { ClockKioskDevice, ClockKioskSettings, ClockMethod } from "@/lib/domain/types";

export type { ClockKioskDevice, ClockKioskSettings, ClockMethod };
export { CLOCK_METHOD_LABEL, clockMethodFor } from "./clock-method";


export const KIOSK_STEP_MS = 30_000;
/** Codes from this many steps back are still accepted (about a minute), for slow scans. */
export const KIOSK_GRACE_STEPS = 2;
export const KIOSK_PAIR_TTL_MS = 30 * 60_000;
export const KIOSK_COOKIE = "mb_kiosk";

export const kioskStep = (ms: number) => Math.floor(ms / KIOSK_STEP_MS);

const sig = (key: string, orgId: string, deviceId: string, step: number) =>
  createHmac("sha256", `${key}:clock-kiosk:v1`).update(`${orgId}|${deviceId}|${step}`).digest("base64url").slice(0, 22);

export function signKioskCode(key: string, orgId: string, deviceId: string, ms: number): { code: string; expiresAt: number } {
  const step = kioskStep(ms);
  return { code: `${orgId}~${deviceId}~${step}~${sig(key, orgId, deviceId, step)}`, expiresAt: (step + 1) * KIOSK_STEP_MS };
}

/** Accepts the raw code or the link the QR holds. */
export function extractKioskCode(scanned: string): string {
  const s = scanned.trim();
  const m = s.match(/[?&]c=([^&#\s]+)/);
  return m ? decodeURIComponent(m[1]!) : s;
}

export type KioskCodeCheck = { ok: true; orgId: string; deviceId: string } | { ok: false; reason: "malformed" | "expired" | "bad_signature" };

export function checkKioskCode(key: string, raw: string, ms: number): KioskCodeCheck {
  const parts = extractKioskCode(raw).split("~");
  if (parts.length !== 4) return { ok: false, reason: "malformed" };
  const [orgId, deviceId, stepText, given] = parts as [string, string, string, string];
  const step = Number(stepText);
  if (!orgId || !deviceId || !Number.isInteger(step) || !given) return { ok: false, reason: "malformed" };
  const now = kioskStep(ms);
  // One step ahead allows for a tablet clock that runs slightly fast.
  if (step > now + 1 || step < now - KIOSK_GRACE_STEPS) return { ok: false, reason: "expired" };
  const want = Buffer.from(sig(key, orgId, deviceId, step));
  const got = Buffer.from(given);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "bad_signature" };
  return { ok: true, orgId, deviceId };
}

export const activeDevices = (settings: ClockKioskSettings | undefined) => (settings?.devices ?? []).filter((d) => !d.revokedAt);
