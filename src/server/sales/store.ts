import "server-only";
import type { HourlySales, StaffingFromSales } from "@/lib/sales/hourly";
import { dataMode } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";
import type { SquareLocation } from "./square";

/** The Square connection's details (not its tokens) and hourly sales. Service access after the caller's permission check. */
export interface SalesConnection {
  provider: "square";
  merchantId?: string;
  merchantName?: string;
  locations: SquareLocation[];
  /** Square location id → Matchbase workplace id (null: not used). */
  locationMap: Record<string, string | null>;
  target: Partial<StaffingFromSales>;
  connectedAt?: string;
  connectedBy?: string;
  lastSyncedAt?: string;
  lastSyncError?: string | null;
  /** Demo only: sales are sample data. */
  sample?: boolean;
}

type DemoSales = { connections: (SalesConnection & { orgId: string })[]; hourly: (HourlySales & { orgId: string })[] };
function demo(): DemoSales {
  const s = db() as unknown as { salesData?: DemoSales };
  s.salesData ??= { connections: [], hourly: [] };
  return s.salesData;
}
const live = () => dataMode() !== "demo";
/** The sales tables haven't been created in this database yet (migration 20261225000008 not run). */
function tableMissing(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || /does not exist|could not find the table/i.test(error.message ?? "");
}
let warned = false;
function warnMissing() {
  if (warned) return;
  warned = true;
  console.error("[sales] The sales_connections / sales_hourly tables are missing. Run supabase/migrations/20261225000008_square_sales.sql on the database.");
}

function fail(what: string, error: { message: string } | null): never {
  throw new StorageError(`Failed to ${what}: ${error?.message ?? "unknown error"}`, "unavailable", { cause: error });
}

export async function loadSalesConnection(orgId: string): Promise<SalesConnection | null> {
  if (!live()) {
    const c = demo().connections.find((x) => x.orgId === orgId);
    if (!c) return null;
    const { orgId: _o, ...rest } = c;
    return rest;
  }
  const { data, error } = await serviceClient().from("sales_connections").select("*").eq("org_id", orgId).maybeSingle();
  if (tableMissing(error)) {
    warnMissing();
    return null;
  }
  if (error) fail("load the Square connection", error);
  if (!data) return null;
  return {
    provider: "square",
    merchantId: data.merchant_id ?? undefined,
    merchantName: data.merchant_name ?? undefined,
    locations: (data.locations ?? []) as SquareLocation[],
    locationMap: (data.location_map ?? {}) as Record<string, string | null>,
    target: (data.target ?? {}) as Partial<StaffingFromSales>,
    connectedAt: data.connected_at ?? undefined,
    connectedBy: data.connected_by ?? undefined,
    lastSyncedAt: data.last_synced_at ?? undefined,
    lastSyncError: data.last_sync_error ?? null,
  };
}

export async function saveSalesConnection(orgId: string, c: SalesConnection): Promise<void> {
  if (!live()) {
    const list = demo().connections;
    const i = list.findIndex((x) => x.orgId === orgId);
    if (i >= 0) list[i] = { ...c, orgId };
    else list.push({ ...c, orgId });
    commit();
    return;
  }
  const { error } = await serviceClient()
    .from("sales_connections")
    .upsert(
      {
        org_id: orgId,
        provider: "square",
        merchant_id: c.merchantId ?? null,
        merchant_name: c.merchantName ?? null,
        locations: c.locations,
        location_map: c.locationMap,
        target: c.target,
        connected_at: c.connectedAt ?? null,
        connected_by: c.connectedBy ?? null,
        last_synced_at: c.lastSyncedAt ?? null,
        last_sync_error: c.lastSyncError ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id" },
    );
  if (error) fail("save the Square connection", error);
}

/** Removes the connection and all stored sales. */
export async function deleteSalesData(orgId: string): Promise<void> {
  if (!live()) {
    const d = demo();
    d.connections = d.connections.filter((x) => x.orgId !== orgId);
    d.hourly = d.hourly.filter((x) => x.orgId !== orgId);
    commit();
    return;
  }
  const sb = serviceClient();
  const a = await sb.from("sales_hourly").delete().eq("org_id", orgId);
  if (a.error) fail("remove stored sales", a.error);
  const b = await sb.from("sales_connections").delete().eq("org_id", orgId);
  if (b.error) fail("remove the Square connection", b.error);
}

/** Replaces the stored hours for one location over [from, to] (dates inclusive). */
export async function replaceHourlySales(orgId: string, locationId: string, from: string, to: string, rows: HourlySales[]): Promise<void> {
  const keep = rows.filter((r) => r.date >= from && r.date <= to);
  if (!live()) {
    const d = demo();
    d.hourly = d.hourly.filter((x) => !(x.orgId === orgId && x.locationId === locationId && x.date >= from && x.date <= to));
    d.hourly.push(...keep.map((r) => ({ ...r, orgId })));
    commit();
    return;
  }
  const sb = serviceClient();
  const del = await sb.from("sales_hourly").delete().eq("org_id", orgId).eq("location_id", locationId).gte("date", from).lte("date", to);
  if (del.error) fail("update stored sales", del.error);
  for (let i = 0; i < keep.length; i += 500) {
    const chunk = keep.slice(i, i + 500).map((r) => ({ org_id: orgId, location_id: locationId, date: r.date, hour: r.hour, cents: r.cents, txn_count: r.count }));
    const ins = await sb.from("sales_hourly").insert(chunk);
    if (ins.error) fail("save sales", ins.error);
  }
}

export async function loadHourlySales(orgId: string, from: string, to: string, locationIds?: string[]): Promise<HourlySales[]> {
  if (!live()) {
    return demo()
      .hourly.filter((x) => x.orgId === orgId && x.date >= from && x.date <= to && (!locationIds || locationIds.includes(x.locationId)))
      .map(({ orgId: _o, ...r }) => r);
  }
  const out: HourlySales[] = [];
  for (let page = 0; page < 50; page++) {
    let q = serviceClient().from("sales_hourly").select("location_id,date,hour,cents,txn_count").eq("org_id", orgId).gte("date", from).lte("date", to);
    if (locationIds) q = q.in("location_id", locationIds.length ? locationIds : ["-"]);
    const { data, error } = await q.order("date").order("hour").range(page * 1000, page * 1000 + 999);
    if (tableMissing(error)) {
      warnMissing();
      return [];
    }
    if (error) fail("load sales", error);
    for (const r of data ?? []) out.push({ locationId: String(r.location_id), date: String(r.date), hour: Number(r.hour), cents: Number(r.cents), count: Number(r.txn_count) });
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** Organisations with a Square connection (for the daily sync). */
export async function connectedSalesOrgs(): Promise<string[]> {
  if (!live()) return demo().connections.filter((c) => !c.sample).map((c) => c.orgId);
  const { data, error } = await serviceClient().from("sales_connections").select("org_id").not("connected_at", "is", null);
  if (tableMissing(error)) {
    warnMissing();
    return [];
  }
  if (error) fail("list Square connections", error);
  return (data ?? []).map((r) => String(r.org_id));
}
