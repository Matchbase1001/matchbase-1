import { NextResponse } from "next/server";
import { requireEmployer } from "@/server/auth/session";
import { authorizeUrl, connectState, squareConfigured } from "@/server/sales/square";

export const dynamic = "force-dynamic";

/** Start connecting Square: the person signs in at Square and approves read-only access to sales. */
export async function GET(req: Request) {
  const ctx = await requireEmployer("payroll:manage_data");
  const back = new URL("/employer/sales", req.url);
  if (!squareConfigured()) {
    back.searchParams.set("square", "not_configured");
    return NextResponse.redirect(back);
  }
  return NextResponse.redirect(authorizeUrl(connectState(ctx.org.id, ctx.user.id)));
}
