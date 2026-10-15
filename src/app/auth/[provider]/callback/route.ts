import { NextResponse, type NextRequest } from "next/server";
import { failRedirect, finishWithProfile, takeHandshake } from "@/server/auth/oauth-finish";
import {
  appleNameFromForm,
  clientId,
  exchangeCode,
  fetchJwks,
  isOAuthProvider,
  OAuthError,
  sameString,
  verifyIdToken,
  type Handshake,
  type OAuthProvider,
  type VerifiedProfile,
} from "@/server/auth/oidc";

interface CallbackParams {
  code: string | null;
  state: string | null;
  error: string | null;
  /** Apple only: the person's name, sent on their first sign-in. */
  user: string | null;
}

/** Google returns here with a GET. */
export async function GET(request: NextRequest, { params }: RouteContext<"/auth/[provider]/callback">) {
  const { provider } = await params;
  if (!isOAuthProvider(provider)) return new NextResponse("Not found", { status: 404 });
  const q = request.nextUrl.searchParams;
  return finish(request, provider, { code: q.get("code"), state: q.get("state"), error: q.get("error"), user: null });
}

/** Apple returns here with a form POST (response_mode=form_post). */
export async function POST(request: NextRequest, { params }: RouteContext<"/auth/[provider]/callback">) {
  const { provider } = await params;
  if (!isOAuthProvider(provider)) return new NextResponse("Not found", { status: 404 });
  const form = await request.formData().catch(() => null);
  const field = (k: string) => {
    const v = form?.get(k);
    return typeof v === "string" ? v : null;
  };
  return finish(request, provider, { code: field("code"), state: field("state"), error: field("error"), user: field("user") });
}

async function verifiedProfile(provider: OAuthProvider, handshake: Handshake, p: CallbackParams): Promise<VerifiedProfile> {
  const idToken = await exchangeCode(handshake, p.code!);
  const opts = { audience: clientId(provider), nonce: handshake.nonce };
  let profile: VerifiedProfile;
  try {
    profile = verifyIdToken(provider, idToken, { ...opts, keys: await fetchJwks(provider) });
  } catch (err) {
    // Providers rotate signing keys; refresh once before giving up.
    if (!(err instanceof OAuthError) || err.message !== "Unknown signing key.") throw err;
    profile = verifyIdToken(provider, idToken, { ...opts, keys: await fetchJwks(provider, fetch, true) });
  }
  if (provider === "apple" && !profile.name) profile.name = appleNameFromForm(p.user);
  return profile;
}

async function finish(request: NextRequest, provider: OAuthProvider, p: CallbackParams) {
  const handshake = await takeHandshake(provider);
  if (!handshake) return failRedirect(request, null, "state");
  if (p.error) return failRedirect(request, handshake, "cancelled");
  if (!p.code || !p.state || !sameString(p.state, handshake.state)) return failRedirect(request, handshake, "state");

  let profile: VerifiedProfile;
  try {
    profile = await verifiedProfile(provider, handshake, p);
  } catch (err) {
    return failRedirect(request, handshake, err instanceof OAuthError ? err.code : "token");
  }
  return finishWithProfile(request, handshake, profile);
}
