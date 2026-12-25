import "server-only";
import { bucketPayments, type HourlySales } from "@/lib/sales/hourly";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { saveTokens, type OAuthTokens } from "@/server/payroll-export/store";
import { SquareError, SquareSession, revokeSquare, type SquareLocation } from "./square";
import { deleteSalesData, loadSalesConnection, replaceHourlySales, saveSalesConnection, type SalesConnection } from "./store";

interface PlaceLite {
  id: string;
  label: string;
  location?: string;
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));

/** Best guess of which Matchbase workplace each Square location is. */
export function autoMapLocations(locations: SquareLocation[], places: PlaceLite[], current: Record<string, string | null> = {}): Record<string, string | null> {
  const map: Record<string, string | null> = {};
  const active = locations.filter((l) => l.status === "ACTIVE");
  for (const l of locations) {
    if (l.id in current) {
      map[l.id] = current[l.id] ?? null;
      continue;
    }
    if (l.status !== "ACTIVE") {
      map[l.id] = null;
      continue;
    }
    if (active.length === 1 && places.length === 1) {
      map[l.id] = places[0]!.id;
      continue;
    }
    const lw = words(`${l.name} ${l.address ?? ""}`);
    let best: { id: string; score: number } | null = null;
    for (const p of places) {
      const pw = words(`${p.label} ${p.location ?? ""}`);
      const score = [...lw].filter((w) => pw.has(w)).length;
      if (score > 0 && (!best || score > best.score)) best = { id: p.id, score };
    }
    map[l.id] = best?.id ?? null;
  }
  return map;
}

export async function completeSquareConnection(orgId: string, userId: string, tokens: OAuthTokens & { merchantId?: string }, places: PlaceLite[]): Promise<SalesConnection> {
  await saveTokens(orgId, "square", { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: tokens.expiresAt });
  const s = SquareSession.fromTokens(orgId, tokens);
  const [merchantName, locations] = await Promise.all([s.merchantName(tokens.merchantId).catch(() => "Square"), s.locations()]);
  const prev = await loadSalesConnection(orgId);
  const conn: SalesConnection = {
    provider: "square",
    merchantId: tokens.merchantId,
    merchantName,
    locations,
    locationMap: autoMapLocations(locations, places, prev?.sample ? {} : prev?.locationMap),
    target: prev?.target ?? {},
    connectedAt: new Date().toISOString(),
    connectedBy: userId,
    lastSyncedAt: undefined,
    lastSyncError: null,
  };
  await saveSalesConnection(orgId, conn);
  return conn;
}

/**
 * Pulls sales for the last `days` days (plus today) from Square for every
 * location that's matched to a workplace, and replaces what's stored for
 * those days. Re-reading recent days picks up refunds.
 */
export async function syncSquareSales(orgId: string, days: number): Promise<{ locations: number; payments: number }> {
  const conn = await loadSalesConnection(orgId);
  if (!conn || conn.sample) return { locations: 0, payments: 0 };
  let total = 0;
  let used = 0;
  try {
    const s = await SquareSession.open(orgId);
    for (const loc of conn.locations) {
      if (!conn.locationMap[loc.id]) continue;
      used++;
      const today = zonedParts(new Date(), loc.timezone).date;
      const from = addDaysToDate(today, -days);
      // A day either side in UTC covers every local hour in the range.
      const begin = new Date(`${addDaysToDate(from, -1)}T00:00:00Z`);
      const rows: HourlySales[] = [];
      for (let t = begin.getTime(); t < Date.now(); t += 7 * 86400_000) {
        const end = Math.min(t + 7 * 86400_000, Date.now());
        const pays = await s.payments(loc.id, new Date(t).toISOString(), new Date(end).toISOString());
        total += pays.length;
        rows.push(...bucketPayments(loc.id, pays.map((p) => ({ at: p.createdAt, cents: p.cents })), loc.timezone));
      }
      // Merge the weekly chunks (an hour can't span chunks, but be safe).
      const merged = new Map<string, HourlySales>();
      for (const r of rows) {
        const k = `${r.date}|${r.hour}`;
        const m = merged.get(k);
        if (m) {
          m.cents += r.cents;
          m.count += r.count;
        } else merged.set(k, { ...r });
      }
      await replaceHourlySales(orgId, loc.id, from, today, [...merged.values()]);
    }
    await saveSalesConnection(orgId, { ...conn, lastSyncedAt: new Date().toISOString(), lastSyncError: null });
  } catch (err) {
    const message = err instanceof SquareError ? err.message : "Couldn't read sales from Square. It will try again tonight.";
    await saveSalesConnection(orgId, { ...conn, lastSyncError: message });
    throw err;
  }
  return { locations: used, payments: total };
}

export async function disconnectSquare(orgId: string): Promise<void> {
  const conn = await loadSalesConnection(orgId);
  await revokeSquare(conn?.merchantId);
  await saveTokens(orgId, "square", null);
  await deleteSalesData(orgId);
}

/** Demo only: eight weeks of believable K-pop shop sales so the screens can be tried without a Square account. */
export async function connectSampleSales(orgId: string, places: (PlaceLite & { timezone?: string })[]): Promise<void> {
  const locations: SquareLocation[] = places.slice(0, 3).map((p, i) => ({ id: `sq_demo_${i + 1}`, name: p.label, timezone: p.timezone ?? "Australia/Melbourne", status: "ACTIVE", address: p.location }));
  const map = Object.fromEntries(locations.map((l, i) => [l.id, places[i]!.id]));
  await saveSalesConnection(orgId, {
    provider: "square",
    merchantName: "Sample shop (demo)",
    locations,
    locationMap: map,
    target: {},
    connectedAt: new Date().toISOString(),
    lastSyncedAt: new Date().toISOString(),
    lastSyncError: null,
    sample: true,
  });
  // Busier afternoons and weekends; a little week-to-week noise from a fixed seed.
  const dayWeight = [0.7, 0.7, 0.8, 0.9, 1.1, 1.6, 1.4];
  const hourShape: Record<number, number> = { 10: 0.5, 11: 0.8, 12: 1.2, 13: 1.4, 14: 1.3, 15: 1.2, 16: 1.1, 17: 0.9, 18: 0.7, 19: 0.5 };
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (const [li, l] of locations.entries()) {
    const today = zonedParts(new Date(), l.timezone).date;
    const from = addDaysToDate(today, -56);
    const rows: HourlySales[] = [];
    for (let d = 0; d <= 56; d++) {
      const date = addDaysToDate(from, d);
      const wd = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
      for (const [h, w] of Object.entries(hourShape)) {
        const cents = Math.round((24000 - li * 6000) * dayWeight[wd]! * w * (0.8 + rnd() * 0.4));
        rows.push({ locationId: l.id, date, hour: Number(h), cents, count: Math.max(1, Math.round(cents / 4500)) });
      }
    }
    await replaceHourlySales(orgId, l.id, from, today, rows);
  }
}
