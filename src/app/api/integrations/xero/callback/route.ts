import { NextResponse } from "next/server";
import { requireEmployer } from "@/server/auth/session";
import { audit } from "@/server/services/audit";
import { completeXeroConnection, exchangeCode, readConnectState, XeroError } from "@/server/payroll-export/xero";

export const dynamic = "force-dynamic";

/** Xero sends the person back here after they sign in. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = new URL("/employer/time/export", req.url);
  back.searchParams.set("provider", "xero");
  const ctx = await requireEmployer("payroll:manage_data");
  const state = readConnectState(url.searchParams.get("state") ?? "");
  // The sign-in must have been started by this person for this organisation.
  if (!state || state.orgId !== ctx.org.id || state.userId !== ctx.user.id) {
    back.searchParams.set("xero", "expired");
    return NextResponse.redirect(back);
  }
  const code = url.searchParams.get("code");
  if (!code) {
    back.searchParams.set("xero", url.searchParams.get("error") === "access_denied" ? "cancelled" : "failed");
    return NextResponse.redirect(back);
  }
  try {
    const tokens = await exchangeCode(code);
    const { tenantName } = await completeXeroConnection(ctx.org.id, ctx.user.id, tokens);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "payroll.xero_connected", targetType: "organisation", targetId: ctx.org.id, detail: tenantName });
    back.searchParams.set("xero", "connected");
  } catch (err) {
    back.searchParams.set("xero", "failed");
    if (err instanceof XeroError) back.searchParams.set("reason", err.message.slice(0, 160));
  }
  return NextResponse.redirect(back);
}
