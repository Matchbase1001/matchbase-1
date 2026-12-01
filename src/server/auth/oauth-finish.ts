import "server-only";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { OAUTH_SIGNUP_COOKIE, OAUTH_STATE_COOKIE } from "./cookie-name";
import { resolveOAuthUser } from "./oauth-accounts";
import type { PendingOAuthSignup } from "./oauth-signup";
import { seal, sitePaths, unseal, type Handshake, type OAuthProvider, type VerifiedProfile } from "./oidc";
import { applicationReturnPath } from "@/lib/jobs/public-link";
import { homeFor, startSession } from "./session";

const PENDING_SIGNUP_SECONDS = 30 * 60;

/** Reads and clears the handshake cookie. It's single-use whatever happens next. */
export async function takeHandshake(provider: OAuthProvider): Promise<Handshake | null> {
  const jar = await cookies();
  const handshake = unseal<Handshake>(jar.get(OAUTH_STATE_COOKIE)?.value);
  jar.delete({ name: OAUTH_STATE_COOKIE, path: "/auth" });
  return handshake?.provider === provider ? handshake : null;
}

export function failRedirect(request: NextRequest, handshake: Handshake | null, code: string) {
  if (handshake?.intent === "reauth") {
    const back = new URL("/employer/account", request.url);
    back.searchParams.set("reauth", code);
    return NextResponse.redirect(back, 303);
  }
  const back = new URL(sitePaths(handshake?.site).login, request.url);
  back.searchParams.set("oauth_error", code);
  if (handshake?.next) back.searchParams.set("next", handshake.next);
  return NextResponse.redirect(back, 303);
}

/**
 * After the provider has told us who this is: confirm a reauth, sign an
 * existing (or newly linked) user in, or send a new person to finish signing up.
 */
export async function finishWithProfile(request: NextRequest, handshake: Handshake, profile: VerifiedProfile) {
  const jar = await cookies();
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url), 303);
  const state = db();
  const now = new Date();

  if (handshake.intent === "reauth") {
    const identity = state.authIdentities?.find((i) => i.provider === profile.provider && i.subject === profile.subject);
    const user = state.users.find((u) => u.id === handshake.uid);
    if (!user || !identity || identity.userId !== user.id) return failRedirect(request, handshake, "wrong_account");
    identity.lastUsedAt = now.toISOString();
    commit();
    await startSession(user.id, handshake.org);
    return go(handshake.next ?? homeFor(user));
  }

  const resolution = resolveOAuthUser(state, profile, now);
  if (resolution.kind === "signup") {
    const pending: PendingOAuthSignup = resolution.pending;
    jar.set(OAUTH_SIGNUP_COOKIE, seal(pending, PENDING_SIGNUP_SECONDS), {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: PENDING_SIGNUP_SECONDS,
    });
    commit();
    if (handshake.next?.startsWith("/join/")) return go(handshake.next);
    const complete = new URL(sitePaths(handshake.site).completeSignup, request.url);
    const back = applicationReturnPath(handshake.next);
    if (back) complete.searchParams.set("next", back);
    return NextResponse.redirect(complete, 303);
  }

  if (resolution.linked) {
    audit({ actorId: resolution.user.id, action: "auth.identity_linked", targetType: "user", targetId: resolution.user.id, detail: `Signed in with ${profile.provider} for the first time` });
  }
  commit();
  jar.delete(OAUTH_SIGNUP_COOKIE);
  await startSession(resolution.user.id);
  return go(handshake.next && !/^\/(employers\/)?signup/.test(handshake.next) ? handshake.next : homeFor(resolution.user));
}
