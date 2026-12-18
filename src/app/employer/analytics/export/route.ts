import { dataMode } from "@/server/db/mode";
import { NextResponse } from "next/server";
import { brand } from "@/config/brand";
import { getEmployerContext } from "@/server/auth/session";
import { audit } from "@/server/services/audit";
import { commit } from "@/server/demo/store";
import { analyticsData } from "@/server/queries/analytics";

const cell = (v: string | number) => {
  const s = String(v);
  // Quote everything and neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Aggregated analytics as CSV. Contains no candidate names or contact details. */
export async function GET(req: Request) {
  const ctx = await getEmployerContext();
  if (!ctx) return new NextResponse("Unauthorised", { status: 401 });
  if (!ctx.can("export:run") || !ctx.can("analytics:view") || !ctx.hasFeature("basic_analytics")) return new NextResponse("Forbidden", { status: 403 });
  // Analytics still runs on demo data only.
  if (dataMode() !== "demo") return new NextResponse("Analytics isn't available on live accounts yet.", { status: 404 });
  const url = new URL(req.url);
  const days = [30, 90, 365].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 90;
  const jobId = url.searchParams.get("job") || undefined;
  const d = analyticsData(ctx, { days, jobId });

  const rows: (string | number)[][] = [
    ["section", "key", "applications", "meets_essentials", "missing_information", "shortlisted_or_later", "hired"],
    ...d.volume.map((v) => ["volume", v.date, v.applications, v.meets, v.missing, "", ""]),
    ...d.sources.map((s) => ["source", s.source, s.applications, s.meets, "", "", ""]),
    ...d.perJob.map((j) => ["job", j.title, j.applications, j.meets, "", j.shortlisted, j.hired]),
    ...d.funnel.map((f) => ["funnel", f.stage, f.count, "", "", "", ""]),
  ];
  audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "analytics.exported", targetType: "organisation", targetId: ctx.org.id, detail: `${days} days${jobId ? `, job ${jobId}` : ""}` });
  commit();
  return new NextResponse(rows.map((r) => r.map(cell).join(",")).join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${brand.name.toLowerCase()}-analytics-${days}d.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
