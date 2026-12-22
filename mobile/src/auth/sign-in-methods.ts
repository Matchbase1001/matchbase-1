import type { SessionResponse } from "@contracts";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { api, ApiError } from "@/api/client";
import { API_BASE_URL } from "@/api/config";

export type SignInTab = "candidate" | "employer";

/** Where the website sends the browser back to; matches the app's URL scheme. */
const RETURN_URL = "matchbase://auth";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function challengeFor(verifier: string): Promise<string> {
  const b64 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 });
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Thrown when the person closes the browser or the Apple sheet; nothing to report. */
export class SignInCancelled extends Error {
  constructor() {
    super("Sign-in was cancelled.");
  }
}

/**
 * Google sign-in, or creating an account, on the website in a private in-app
 * browser. The website hands back a one-time code that only this app can use:
 * it keeps the random verifier, the website only saw its hash.
 */
export async function signInOnWebsite(flow: "google" | "signup", tab: SignInTab): Promise<SessionResponse> {
  const verifier = base64Url(Crypto.getRandomBytes(32));
  const url = new URL("/auth/mobile/start", API_BASE_URL);
  url.searchParams.set("flow", flow);
  url.searchParams.set("tab", tab);
  url.searchParams.set("challenge", await challengeFor(verifier));
  const result = await WebBrowser.openAuthSessionAsync(url.toString(), RETURN_URL, { preferEphemeralSession: true });
  if (result.type !== "success") throw new SignInCancelled();
  const back = new URL(result.url);
  const code = back.searchParams.get("code");
  if (!code) {
    const error = back.searchParams.get("error");
    if (error === "cancelled") throw new SignInCancelled();
    throw new ApiError(400, "bad_request", error === "expired" ? "That took too long. Please try again." : "Sign-in didn't finish. Please try again.");
  }
  return api.post<SessionResponse>("/auth/mobile-exchange", { code, verifier });
}

export async function appleSignInAvailable(): Promise<boolean> {
  return Platform.OS === "ios" && (await AppleAuthentication.isAvailableAsync());
}

/** Sign in with Apple, then exchange Apple's token for a Matchbase session. */
export async function signInWithApple(tab: SignInTab): Promise<SessionResponse> {
  const rawNonce = base64Url(Crypto.getRandomBytes(32));
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashedNonce,
    });
  } catch (err) {
    if ((err as { code?: string }).code === "ERR_REQUEST_CANCELED") throw new SignInCancelled();
    throw err;
  }
  if (!credential.identityToken) throw new ApiError(400, "bad_request", "Apple didn't return a sign-in token. Please try again.");
  return api.post<SessionResponse>("/auth/apple", {
    identityToken: credential.identityToken,
    nonce: rawNonce,
    givenName: credential.fullName?.givenName ?? undefined,
    familyName: credential.fullName?.familyName ?? undefined,
    tab,
  });
}

/** Opens a website page (forgot password, terms) in the in-app browser. */
export function openWebsitePage(path: string) {
  return WebBrowser.openBrowserAsync(new URL(path, API_BASE_URL).toString());
}
