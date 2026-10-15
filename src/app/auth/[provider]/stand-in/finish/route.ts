import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { failRedirect, finishWithProfile, takeHandshake } from "@/server/auth/oauth-finish";
import { isOAuthProvider, sameString, standInAvailable, type VerifiedProfile } from "@/server/auth/oidc";
import { db } from "@/server/demo/store";

/** Development only: turns the stand-in form into the profile Google or Apple would have returned. */
export async function POST(request: NextRequest, { params }: RouteContext<"/auth/[provider]/stand-in/finish">) {
  const { provider } = await params;
  if (!isOAuthProvider(provider) || !standInAvailable(provider)) return new NextResponse("Not found", { status: 404 });

  const form = await request.formData().catch(() => null);
  const field = (k: string) => {
    const v = form?.get(k);
    return typeof v === "string" ? v.trim() : "";
  };
  const handshake = await takeHandshake(provider);
  if (!handshake || !sameString(field("state"), handshake.state)) return failRedirect(request, handshake, "state");
  if (field("cancel")) return failRedirect(request, handshake, "cancelled");

  const preset = field("preset") ? db().users.find((u) => u.id === field("preset")) : undefined;
  const email = (preset?.email ?? field("email")).toLowerCase().slice(0, 120) || undefined;
  const name = (preset?.name ?? field("name")).slice(0, 80) || undefined;
  const key = email ?? name;
  const profile: VerifiedProfile = {
    provider,
    // Stable per email (or name), like a real provider account id.
    subject: `standin-${key ? createHash("sha256").update(`${provider}:${key}`).digest("hex").slice(0, 24) : randomBytes(12).toString("hex")}`,
    email,
    emailVerified: !!email && (!!preset || field("emailVerified") === "on"),
    name,
  };
  return finishWithProfile(request, handshake, profile);
}
