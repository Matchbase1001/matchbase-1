import type { ApiErrorBody, ApiErrorCode } from "@contracts";
import { API_BASE_URL, API_URL_IS_CONFIGURED } from "./config";

export type ClientErrorCode = ApiErrorCode | "unreachable" | "timeout";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ClientErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * The signed-in session. Live servers hand out a short-lived Supabase access
 * token plus a refresh token; demo servers hand out one long-lived token.
 */
export interface ClientSession {
  token: string;
  refreshToken?: string;
  /** ISO time the access token stops working. */
  expiresAt?: string;
  /** Active organisation, sent as X-Matchbase-Org. */
  orgId?: string;
}

let session: ClientSession | null = null;
let onUnauthorized: (() => void) | null = null;
let onSessionChange: ((next: ClientSession | null) => void) | null = null;
let refreshing: Promise<"ok" | "rejected" | "failed"> | null = null;

export function setSession(next: ClientSession | null) {
  session = next;
}

export function getSession(): ClientSession | null {
  return session;
}

/** Kept for older call sites: replaces only the token. */
export function setToken(next: string | null) {
  session = next ? { ...(session ?? {}), token: next } : null;
}

/** Called when an authenticated request comes back 401 and the session can't be renewed. */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

/** Called after the client renews the access token, so it can be saved on the device. */
export function setSessionChangeHandler(handler: ((next: ClientSession | null) => void) | null) {
  onSessionChange = handler;
}

/**
 * What happened when the client tried to renew the access token.
 * - ok: new tokens saved.
 * - rejected: the server said the sign-in really has ended (refresh token revoked). Only this signs out.
 * - failed: no answer, a timeout or a server error. Nothing is known about the session, so it is kept.
 */
type Renewal = "ok" | "rejected" | "failed";

/** Exchanges the refresh token once, however many requests are waiting on it. */
async function renew(): Promise<Renewal> {
  const current = session;
  if (!current?.refreshToken) return "rejected";
  refreshing ??= (async (): Promise<Renewal> => {
    // A slow network at wake-up is common: try twice before giving up for now.
    for (let tryNo = 0; tryNo < 2; tryNo++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: current.refreshToken }),
          signal: controller.signal,
        });
        if (res.status === 401 || res.status === 400) return "rejected";
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { token: string; refreshToken?: string; expiresAt?: string };
        if (!body.token) throw new Error("no token");
        // Someone else may have renewed in the meantime; keep the newest org choice.
        session = { ...(session ?? current), token: body.token, refreshToken: body.refreshToken ?? current.refreshToken, expiresAt: body.expiresAt };
        onSessionChange?.(session);
        return "ok";
      } catch {
        if (tryNo === 0) await new Promise((r) => setTimeout(r, 1_500));
      } finally {
        clearTimeout(timer);
      }
    }
    return "failed";
  })().finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** Renew a little before the access token runs out (it lasts about an hour). */
function expiresSoon(s: ClientSession, withinMs = 5 * 60_000) {
  return !!s.refreshToken && !!s.expiresAt && Date.parse(s.expiresAt) - Date.now() < withinMs;
}

/** Call when the app comes back to the foreground, so the first screen doesn't wait on an expired token. */
export async function renewIfNeeded(): Promise<void> {
  if (session && expiresSoon(session, 10 * 60_000)) await renew();
}

const TIMEOUT_MS = 15_000;

function unreachableMessage() {
  const hint = API_URL_IS_CONFIGURED
    ? "Check that the web app is running and that your phone is on the same Wi-Fi network."
    : "Start the web app with `npm run dev -- -H 0.0.0.0`, or set EXPO_PUBLIC_API_URL to your computer's address.";
  return `Can't reach the Matchbase server at ${API_BASE_URL}. ${hint}`;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export async function request<T>(method: Method, path: string, body?: unknown, retried = false): Promise<T> {
  if (session && expiresSoon(session) && !path.startsWith("/auth/")) await renew();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const sent = session;
  const sentWithToken = sent?.token ?? null;
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(sentWithToken ? { Authorization: `Bearer ${sentWithToken}` } : {}),
        ...(sent?.orgId ? { "X-Matchbase-Org": sent.orgId } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new ApiError(0, "timeout", `The Matchbase server at ${API_BASE_URL} took too long to respond. Try again.`);
    throw new ApiError(0, "unreachable", unreachableMessage());
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const error = (json as ApiErrorBody | null)?.error;
    if (res.status === 401 && sentWithToken && !path.startsWith("/auth/")) {
      // Another request already renewed the token while this one was in flight: just retry.
      if (!retried && session?.token && session.token !== sentWithToken) return request<T>(method, path, body, true);
      if (!retried && sentWithToken === session?.token) {
        const renewal = await renew();
        if (renewal === "ok") return request<T>(method, path, body, true);
        // Couldn't reach the server to renew: keep the sign-in and report a connection problem.
        if (renewal === "failed") throw new ApiError(0, "unreachable", "Couldn't reach Matchbase to refresh your sign-in. Check your connection and try again.");
      }
      if (sentWithToken === session?.token) onUnauthorized?.();
    }
    if (!error)
      throw new ApiError(res.status, "internal", res.status === 404 ? `This server doesn't have the Matchbase mobile API (${API_BASE_URL}).` : "Something went wrong on the server. Try again.");
    throw new ApiError(res.status, error.code, error.message, error.fields);
  }
  return json as T;
}

/** Upload a file (multipart). Renews the sign-in first, like any other request. */
export async function uploadFile<T>(path: string, field: string, file: { uri: string; name: string; type: string }, retried = false): Promise<T> {
  if (session && expiresSoon(session)) await renew();
  const form = new FormData();
  // React Native sends a { uri, name, type } entry as the file's bytes.
  form.append(field, file as unknown as Blob);
  const sentWithToken = session?.token ?? null;
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      method: "POST",
      headers: { Accept: "application/json", ...(sentWithToken ? { Authorization: `Bearer ${sentWithToken}` } : {}), ...(session?.orgId ? { "X-Matchbase-Org": session.orgId } : {}) },
      body: form,
    });
  } catch {
    throw new ApiError(0, "unreachable", "The upload didn't go through. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as (T & ApiErrorBody) | null;
  if (!res.ok) {
    if (res.status === 401 && !retried && (await renew()) === "ok") return uploadFile<T>(path, field, file, true);
    const error = json?.error;
    throw new ApiError(res.status, error?.code ?? "internal", error?.message ?? "The upload didn't work. Try again.", error?.fields);
  }
  return json as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong. Try again.";
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}
