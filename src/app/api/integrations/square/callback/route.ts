import { NextResponse } from "next/server";
import { requireEmployer } from "@/server/auth/session";
import { exchangeCode, readConnectState, SquareError } from "@/server/sales/square";
import { completeSquareConnection, syncSquareSales } from "@/server/sales/sync";
import { audit } from "@/server/services/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Square sends the person back here after they approve. Then the last eight weeks of sales are read. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = new URL("/employer/sales", req.url);
  const ctx = await requireEmployer("payroll:manage_data");
  const state = readConnectState(url.searchParams.get("state") ?? "");
  if (!state || state.orgId !== ctx.org.id || state.userId !== ctx.user.id) {
    back.searchParams.set("square", "expired");
    return NextResponse.redirect(back);
  }
  const code = url.searchParams.get("code");
  if (!code) {
    back.searchParams.set("square", url.searchParams.get("error") === "access_denied" ? "cancelled" : "failed");
    return NextResponse.redirect(back);
  }
  try {
    const tokens = await exchangeCode(code);
    const conn = await completeSquareConnection(ctx.org.id, ctx.user.id, tokens, (ctx.org.workplaces ?? []).map((w) => ({ id: w.id, label: w.label, location: w.location })));
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "sales.square_connected", targetType: "organisation", targetId: ctx.org.id, detail: conn.merchantName });
    back.searchParams.set("square", "connected");
    try {
      await syncSquareSales(ctx.org.id, 56);
    } catch {
      back.searchParams.set("square", "connected_sync_later");
    }
  } catch (err) {
    back.searchParams.set("square", "failed");
    if (err instanceof SquareError) back.searchParams.set("reason", err.message.slice(0, 160));
  }
  return NextResponse.redirect(back);
}
