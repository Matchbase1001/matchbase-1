import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { brand } from "@/config/brand";
import { KIOSK_COOKIE } from "@/lib/workforce/clock-kiosk";
import { currentKioskCode, kioskFromCookie } from "@/server/clock-kiosk";

export const dynamic = "force-dynamic";

/** The clock-in tablet asks for its current code (a QR picture) every few seconds. */
export async function GET() {
  const session = await kioskFromCookie((await cookies()).get(KIOSK_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "not_paired" }, { status: 401, headers: { "cache-control": "no-store" } });
  const { code, expiresAt } = currentKioskCode(session);
  const link = `${brand.siteUrl.replace(/\/$/, "")}/clock/k?c=${encodeURIComponent(code)}`;
  const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B1B3F", light: "#FFFFFF" } });
  return NextResponse.json({ svg, expiresAt, now: Date.now() }, { headers: { "cache-control": "no-store" } });
}
