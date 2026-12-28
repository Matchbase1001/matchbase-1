import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import type { Workplace } from "@/lib/domain/types";
import { KIOSK_PAIR_TTL_MS, checkKioskCode, signKioskCode, type ClockKioskDevice, type ClockKioskSettings, type ClockMethod } from "@/lib/workforce/clock-kiosk";
import { dataMode } from "@/server/db/mode";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { loadOrganisationBrief } from "@/server/queries/workplace";
import { serviceClient } from "@/server/supabase/clients";
import { newId } from "@/server/util/ids";
import { UserFacingError } from "@/server/actions/result";

/**
 * Clock-in tablets are kept in organisations.settings.clockKiosk. Only this module
 * writes that key (the workforce save keeps whatever is in the database), so a
 * tablet being paired or removed is never undone by another save.
 */

const key = () => env.SESSION_SECRET;
const hash = (s: string) => createHash("sha256").update(`clock-kiosk:${s}`).digest("base64url");
const sameHash = (a: string | undefined, b: string) => {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const isoNow = () => new Date().toISOString();

export async function loadKioskSettings(orgId: string): Promise<ClockKioskSettings> {
  if (dataMode() === "demo") {
    const org = db().organisations.find((o) => o.id === orgId);
    return structuredClone(org?.settings.clockKiosk ?? { devices: [] });
  }
  const { data, error } = await serviceClient().from("organisations").select("settings").eq("id", orgId).maybeSingle();
  if (error) throw new StorageError(`Could not load clock-in tablets: ${error.message}`, "unavailable", { cause: error });
  const s = (data?.settings as { clockKiosk?: ClockKioskSettings } | null)?.clockKiosk;
  return { devices: s?.devices ?? [], methods: s?.methods ?? {} };
}

/** Read, change and save the clock-in tablet settings for one organisation. */
async function updateKioskSettings<T>(orgId: string, change: (s: ClockKioskSettings) => T): Promise<T> {
  if (dataMode() === "demo") {
    const org = db().organisations.find((o) => o.id === orgId);
    if (!org) throw new UserFacingError("Business not found.");
    const s: ClockKioskSettings = org.settings.clockKiosk ?? { devices: [] };
    const out = change(s);
    org.settings.clockKiosk = s;
    commit();
    return out;
  }
  const sb = serviceClient();
  const { data, error } = await sb.from("organisations").select("settings").eq("id", orgId).maybeSingle();
  if (error || !data) throw new StorageError(`Could not load clock-in tablets: ${error?.message ?? "not found"}`, "unavailable", { cause: error });
  const settings = (data.settings ?? {}) as Record<string, unknown>;
  const s: ClockKioskSettings = { devices: [], methods: {}, ...((settings.clockKiosk as ClockKioskSettings | undefined) ?? {}) };
  const out = change(s);
  const { error: saveError } = await sb.from("organisations").update({ settings: { ...settings, clockKiosk: s } }).eq("id", orgId);
  if (saveError) throw new StorageError(`Could not save clock-in tablets: ${saveError.message}`, "unavailable", { cause: saveError });
  return out;
}

export async function setClockMethod(orgId: string, workplaceId: string, method: ClockMethod) {
  await updateKioskSettings(orgId, (s) => {
    s.methods = { ...(s.methods ?? {}), [workplaceId]: method };
  });
}

/** A new tablet waiting to be paired. The pairing link works once, for 30 minutes. */
export async function createKioskDevice(args: { orgId: string; workplaceId: string; label: string; userId: string }): Promise<{ device: ClockKioskDevice; pairToken: string }> {
  const pairSecret = randomBytes(18).toString("base64url");
  const device: ClockKioskDevice = {
    id: newId("kiosk"),
    workplaceId: args.workplaceId,
    label: args.label.trim().slice(0, 60) || "Clock-in tablet",
    createdAt: isoNow(),
    createdBy: args.userId,
    pairHash: hash(pairSecret),
    pairExpiresAt: new Date(Date.now() + KIOSK_PAIR_TTL_MS).toISOString(),
  };
  await updateKioskSettings(args.orgId, (s) => {
    // Tablets that were never paired and whose link ran out are tidied away.
    s.devices = s.devices.filter((d) => d.secretHash || d.revokedAt || !d.pairExpiresAt || d.pairExpiresAt > isoNow());
    s.devices.push(device);
  });
  return { device, pairToken: `${args.orgId}~${device.id}~${pairSecret}` };
}

/** Pair a tablet from its link. Returns the value to keep in the tablet's cookie. */
export async function pairKioskDevice(pairToken: string): Promise<string> {
  const [orgId, deviceId, secret] = pairToken.split("~");
  if (!orgId || !deviceId || !secret) throw new UserFacingError("This set-up link isn't complete. Make a new one from Time & attendance.");
  const deviceSecret = randomBytes(24).toString("base64url");
  await updateKioskSettings(orgId, (s) => {
    const d = s.devices.find((x) => x.id === deviceId);
    if (!d || d.revokedAt) throw new UserFacingError("This tablet was removed. Make a new set-up link.");
    if (d.secretHash) throw new UserFacingError("This set-up link was already used. Make a new one if you need another tablet.");
    if (!d.pairExpiresAt || d.pairExpiresAt < isoNow() || !sameHash(d.pairHash, hash(secret))) throw new UserFacingError("This set-up link has run out. Make a new one from Time & attendance.");
    d.secretHash = hash(deviceSecret);
    d.pairHash = undefined;
    d.pairExpiresAt = undefined;
    d.pairedAt = isoNow();
    d.lastSeenAt = d.pairedAt;
  });
  return `${orgId}~${deviceId}~${deviceSecret}`;
}

export async function revokeKioskDevice(orgId: string, deviceId: string) {
  await updateKioskSettings(orgId, (s) => {
    const d = s.devices.find((x) => x.id === deviceId);
    if (!d) throw new UserFacingError("Tablet not found.");
    d.revokedAt = isoNow();
    d.secretHash = undefined;
    d.pairHash = undefined;
  });
}

export interface KioskSession {
  orgId: string;
  orgName: string;
  device: ClockKioskDevice;
  workplace: Workplace | undefined;
}

/** The tablet behind a cookie value, or null when it was removed or never paired. */
export async function kioskFromCookie(value: string | undefined): Promise<KioskSession | null> {
  if (!value) return null;
  const [orgId, deviceId, secret] = value.split("~");
  if (!orgId || !deviceId || !secret) return null;
  const [settings, org] = await Promise.all([loadKioskSettings(orgId), loadOrganisationBrief(orgId)]);
  const device = settings.devices.find((d) => d.id === deviceId);
  if (!org || !device || device.revokedAt || !sameHash(device.secretHash, hash(secret))) return null;
  // Note when the tablet was last on, at most every 10 minutes.
  if (!device.lastSeenAt || Date.now() - new Date(device.lastSeenAt).getTime() > 10 * 60_000) {
    await updateKioskSettings(orgId, (s) => {
      const d = s.devices.find((x) => x.id === deviceId);
      if (d) d.lastSeenAt = isoNow();
    }).catch(() => undefined);
  }
  return { orgId, orgName: org.name, device, workplace: (org.workplaces ?? []).find((w) => w.id === device.workplaceId) };
}

export const currentKioskCode = (s: KioskSession) => signKioskCode(key(), s.orgId, s.device.id, Date.now());

/**
 * Check a code scanned by an employee's phone. Throws a message for the person when
 * it can't be used. Returns the tablet that showed it.
 */
export async function verifyKioskScan(args: { code: string; orgId: string; workplaceIds: readonly string[] }): Promise<{ deviceId: string; label: string; workplaceId: string }> {
  const check = checkKioskCode(key(), args.code, Date.now());
  if (!check.ok) {
    throw new UserFacingError(check.reason === "expired" ? "That code has changed. Scan the tablet again." : "That isn't a Matchbase clock-in code. Scan the code on the shop tablet.");
  }
  if (check.orgId !== args.orgId) throw new UserFacingError("That tablet belongs to another business.");
  const settings = await loadKioskSettings(check.orgId);
  const device = settings.devices.find((d) => d.id === check.deviceId);
  if (!device || device.revokedAt || !device.secretHash) throw new UserFacingError("That tablet has been removed. Ask your manager.");
  if (args.workplaceIds.length && !args.workplaceIds.includes(device.workplaceId)) throw new UserFacingError("That tablet is at a workplace you aren't set up for. Ask your manager.");
  return { deviceId: device.id, label: device.label, workplaceId: device.workplaceId };
}
