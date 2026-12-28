"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { KIOSK_COOKIE } from "@/lib/workforce/clock-kiosk";
import { requireEmployer } from "@/server/auth/session";
import { createKioskDevice, pairKioskDevice, revokeKioskDevice, setClockMethod } from "@/server/clock-kiosk";
import { audit } from "@/server/services/audit";
import { run, UserFacingError, type ActionResult } from "./result";

const ONE_YEAR = 60 * 60 * 24 * 365;

async function setKioskCookie(value: string) {
  (await cookies()).set(KIOSK_COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: ONE_YEAR });
}

function workplaceOf(ctx: Awaited<ReturnType<typeof requireEmployer>>, workplaceId: string) {
  const wp = (ctx.org.workplaces ?? []).find((w) => w.id === workplaceId);
  if (!wp) throw new UserFacingError("Workplace not found.");
  return wp;
}

/** Choose how staff at a workplace clock in. */
export async function saveClockMethod(input: { workplaceId: string; method: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("settings:manage");
    const v = z.object({ workplaceId: z.string().min(1), method: z.enum(["location", "scan_or_location", "scan"]) }).parse(input);
    const wp = workplaceOf(ctx, v.workplaceId);
    await setClockMethod(ctx.org.id, wp.id, v.method);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "org.clock_method_set", targetType: "organisation", targetId: ctx.org.id, detail: `${wp.label}: ${v.method}` });
    revalidatePath("/employer/time");
  });
}

/** Make a set-up link for a tablet somewhere else. */
export async function createClockTablet(input: { workplaceId: string; label?: string }): Promise<ActionResult<{ pairToken: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("settings:manage");
    const wp = workplaceOf(ctx, input.workplaceId);
    const { pairToken, device } = await createKioskDevice({ orgId: ctx.org.id, workplaceId: wp.id, label: input.label || `${wp.label} tablet`, userId: ctx.user.id });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "org.clock_tablet_created", targetType: "organisation", targetId: device.id, detail: wp.label });
    revalidatePath("/employer/time");
    return { pairToken };
  });
}

/** Turn the device the manager is using right now into the clock-in tablet. */
export async function pairThisDeviceAsClockTablet(input: { workplaceId: string; label?: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("settings:manage");
    const wp = workplaceOf(ctx, input.workplaceId);
    const { pairToken, device } = await createKioskDevice({ orgId: ctx.org.id, workplaceId: wp.id, label: input.label || `${wp.label} tablet`, userId: ctx.user.id });
    await setKioskCookie(await pairKioskDevice(pairToken));
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "org.clock_tablet_paired", targetType: "organisation", targetId: device.id, detail: wp.label });
    revalidatePath("/employer/time");
  });
}

export async function removeClockTablet(input: { deviceId: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("settings:manage");
    await revokeKioskDevice(ctx.org.id, input.deviceId);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "org.clock_tablet_removed", targetType: "organisation", targetId: input.deviceId, detail: "" });
    revalidatePath("/employer/time");
  });
}

/** Pair from a set-up link opened on the tablet. Needs no sign-in: the link is the permission. */
export async function pairClockTablet(input: { pairToken: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    await setKioskCookie(await pairKioskDevice(z.string().min(10).max(300).parse(input.pairToken)));
  });
}

/** For the app: each workplace's clock method, whether a tablet is set up, and the GPS area. */
export async function clockMethodsOverview(): Promise<ActionResult<{ workplaces: { id: string; label: string; method: string; tablets: number; radiusM: number | null }[]; canEdit: boolean }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const { loadKioskSettings } = await import("@/server/clock-kiosk");
    const k = await loadKioskSettings(ctx.org.id);
    return {
      workplaces: (ctx.org.workplaces ?? []).map((w) => ({
        id: w.id,
        label: w.label,
        method: k.methods?.[w.id] ?? "location",
        tablets: k.devices.filter((d) => d.workplaceId === w.id && !d.revokedAt && d.secretHash).length,
        radiusM: w.latitude !== undefined && w.geofenceRadiusM ? w.geofenceRadiusM : null,
      })),
      canEdit: ctx.can("settings:manage"),
    };
  });
}
