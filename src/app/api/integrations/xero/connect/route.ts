import { NextResponse } from "next/server";
import { requireEmployer } from "@/server/auth/session";
import { authorizeUrl, connectState, xeroConfigured } from "@/server/payroll-export/xero";

export const dynamic = "force-dynamic";

/** Start connecting Xero: sends the person to Xero to sign in and pick the organisation. */
export async function GET(req: Request) {
  const ctx = await requireEmployer("payroll:manage_data");
  const back = new URL("/employer/time/export", req.url);
  if (!xeroConfigured()) {
    back.searchParams.set("xero", "not_configured");
    return NextResponse.redirect(back);
  }
  return NextResponse.redirect(authorizeUrl(connectState(ctx.org.id, ctx.user.id)));
}
