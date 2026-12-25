import "server-only";
import { DEFAULT_SALES_TARGET, salesWeekView, type SalesWeekView, type StaffingFromSales } from "@/lib/sales/hourly";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { loadHourlySales, loadSalesConnection } from "./store";

export const salesTargetOf = (t: Partial<StaffingFromSales> | undefined): StaffingFromSales => ({ ...DEFAULT_SALES_TARGET, ...(t ?? {}) });

/** Sales for one workplace and week, from the Square locations matched to it. Null when nothing is connected or matched. */
export async function workplaceSalesWeek(orgId: string, workplaceId: string, weekMonday: string, timeZone: string): Promise<(SalesWeekView & { target: StaffingFromSales }) | null> {
  const conn = await loadSalesConnection(orgId);
  if (!conn?.connectedAt) return null;
  const locs = Object.entries(conn.locationMap).filter(([, w]) => w === workplaceId).map(([l]) => l);
  if (!locs.length) return null;
  const from = addDaysToDate(weekMonday, -7 * 7);
  const to = addDaysToDate(weekMonday, 6);
  const rows = await loadHourlySales(orgId, from, to, locs);
  if (!rows.length) return null;
  const target = salesTargetOf(conn.target);
  const today = zonedParts(new Date(), timeZone).date;
  return { ...salesWeekView(rows, weekMonday, today, target), target };
}

