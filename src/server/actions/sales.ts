"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_SALES_TARGET, planFromSales, typicalWeek, type SalesWeekView, type StaffingFromSales } from "@/lib/sales/hourly";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { connectSampleSales, disconnectSquare, syncSquareSales } from "@/server/sales/sync";
import { squareConfigured, SquareError } from "@/server/sales/square";
import { loadHourlySales, loadSalesConnection, saveSalesConnection } from "@/server/sales/store";
import { workplaceSalesWeek } from "@/server/sales/view";
import { audit } from "@/server/services/audit";
import { run, UserFacingError, type ActionResult } from "./result";
import { saveStaffingPlan } from "./workforce";

export interface SalesStatus {
  configured: boolean;
  demo: boolean;
  connected: boolean;
  sample: boolean;
  merchantName?: string;
  lastSyncedAt?: string;
  lastSyncError?: string | null;
  locations: { id: string; name: string; address?: string; active: boolean; workplaceId: string | null }[];
  workplaces: { id: string; label: string }[];
  target: StaffingFromSales;
  canManage: boolean;
}

const targetOf = (t: Partial<StaffingFromSales> | undefined): StaffingFromSales => ({ ...DEFAULT_SALES_TARGET, ...(t ?? {}) });

export async function salesStatus(): Promise<ActionResult<SalesStatus>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:view");
    const conn = await loadSalesConnection(ctx.org.id);
    return {
      configured: squareConfigured(),
      demo: dataMode() === "demo",
      connected: !!conn?.connectedAt,
      sample: !!conn?.sample,
      merchantName: conn?.merchantName,
      lastSyncedAt: conn?.lastSyncedAt,
      lastSyncError: conn?.lastSyncError ?? null,
      locations: (conn?.locations ?? []).map((l) => ({ id: l.id, name: l.name, address: l.address, active: l.status === "ACTIVE", workplaceId: conn?.locationMap[l.id] ?? null })),
      workplaces: (ctx.org.workplaces ?? []).map((w) => ({ id: w.id, label: w.label })),
      target: targetOf(conn?.target),
      canManage: ctx.can("payroll:manage_data"),
    };
  });
}

export async function saveSalesSettings(input: { locationMap: Record<string, string | null>; target: { salesPerStaffHourCents: number; minStaff: number; maxStaff: number } }): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:manage_data");
    const conn = await loadSalesConnection(ctx.org.id);
    if (!conn) throw new UserFacingError("Connect Square first.");
    const places = new Set((ctx.org.workplaces ?? []).map((w) => w.id));
    const map: Record<string, string | null> = {};
    for (const l of conn.locations) {
      const v = input.locationMap[l.id];
      map[l.id] = v && places.has(v) ? v : null;
    }
    const t = input.target;
    if (!(t.salesPerStaffHourCents >= 1000 && t.salesPerStaffHourCents <= 1_000_000)) throw new UserFacingError("Sales per staff hour should be between $10 and $10,000.");
    if (!(t.minStaff >= 0 && t.minStaff <= 20 && t.maxStaff >= Math.max(1, t.minStaff) && t.maxStaff <= 100)) throw new UserFacingError("Check the fewest and most people.");
    const remapped = Object.keys(map).some((k) => map[k] && map[k] !== conn.locationMap[k]);
    await saveSalesConnection(ctx.org.id, { ...conn, locationMap: map, target: { salesPerStaffHourCents: Math.round(t.salesPerStaffHourCents), minStaff: Math.round(t.minStaff), maxStaff: Math.round(t.maxStaff) } });
    if (remapped && !conn.sample) await syncSquareSales(ctx.org.id, 56).catch(() => undefined);
    revalidatePath("/employer/sales");
    revalidatePath("/employer/roster");
  });
}

export async function syncSalesNow(): Promise<ActionResult<{ locations: number; payments: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:manage_data");
    const conn = await loadSalesConnection(ctx.org.id);
    if (!conn) throw new UserFacingError("Connect Square first.");
    try {
      const r = await syncSquareSales(ctx.org.id, conn.lastSyncedAt ? 14 : 56);
      revalidatePath("/employer/sales");
      revalidatePath("/employer/roster");
      return r;
    } catch (err) {
      if (err instanceof SquareError) throw new UserFacingError(err.message);
      throw err;
    }
  });
}

export async function disconnectSales(): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:manage_data");
    await disconnectSquare(ctx.org.id);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "sales.square_disconnected", targetType: "organisation", targetId: ctx.org.id });
    revalidatePath("/employer/sales");
    revalidatePath("/employer/roster");
  });
}

/** Demo only: sample sales, so the screens can be tried without a Square account. */
export async function loadSampleSales(): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:manage_data");
    if (dataMode() !== "demo") throw new UserFacingError("Sample sales are only for the demo.");
    await connectSampleSales(ctx.org.id, (ctx.org.workplaces ?? []).map((w) => ({ id: w.id, label: w.label, location: w.location, timezone: w.timezone })));
    revalidatePath("/employer/sales");
    revalidatePath("/employer/roster");
  });
}

export async function salesWeek(input: { workplaceId?: string; weekMonday: string }): Promise<ActionResult<(SalesWeekView & { target: StaffingFromSales }) | null>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:view");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekMonday)) throw new UserFacingError("Choose a week.");
    const place = (ctx.org.workplaces ?? []).find((w) => w.id === input.workplaceId) ?? ctx.org.workplaces?.[0];
    if (!place) return null;
    return workplaceSalesWeek(ctx.org.id, place.id, input.weekMonday, place.timezone || ctx.org.settings.timezone || "Australia/Melbourne");
  });
}

/** Sets the auto-roster's staff needs from a typical week of sales (keeps opening hours and shift rules). */
export async function staffingFromSales(input: { workplaceId: string }): Promise<ActionResult<{ blocks: number; weeksUsed: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!ctx.can("payroll:view")) throw new UserFacingError("Seeing sales needs payroll access.");
    const place = (ctx.org.workplaces ?? []).find((w) => w.id === input.workplaceId);
    if (!place) throw new UserFacingError("Workspace not found.");
    const conn = await loadSalesConnection(ctx.org.id);
    const locs = Object.entries(conn?.locationMap ?? {}).filter(([, w]) => w === place.id).map(([l]) => l);
    if (!conn || !locs.length) throw new UserFacingError("Match a Square location to this workspace first.");
    const tz = place.timezone || ctx.org.settings.timezone || "Australia/Melbourne";
    const today = zonedParts(new Date(), tz).date;
    const monday = addDaysToDate(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
    const rows = await loadHourlySales(ctx.org.id, addDaysToDate(monday, -42), addDaysToDate(monday, -1), locs);
    const profile = typicalWeek(rows, monday, 6);
    if (!profile.weeksUsed) throw new UserFacingError("There are no sales from recent weeks yet. Sync Square first.");
    const plan = planFromSales(ctx.org.settings.staffingPlans?.[place.id], profile, targetOf(conn.target));
    const saved = await saveStaffingPlan({ workplaceId: place.id, plan });
    if (!saved.ok) throw new UserFacingError(saved.error);
    revalidatePath("/employer/sales");
    return { blocks: Object.values(plan.days).reduce((t, d) => t + d.needs.length, 0), weeksUsed: profile.weeksUsed };
  });
}
