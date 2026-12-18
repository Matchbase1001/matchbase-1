import "server-only";
import { withBearer } from "@/server/auth/bearer";
import { getSessionUser } from "@/server/auth/session";
import { ApiError, errorBody, toErrorResponse } from "./http";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiContext {
  req: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Raw bearer token, if any. Session resolution goes through the auth helpers, not this. */
  token: string | null;
  ip: string;
}

export interface ApiRoute {
  method: Method;
  segments: string[];
  /** Public routes (sign-in) run without a session; everything else requires a valid bearer token. */
  public: boolean;
  handler: (c: ApiContext) => Promise<unknown>;
}

export function route(method: Method, path: string, handler: ApiRoute["handler"], opts: { public?: boolean } = {}): ApiRoute {
  return { method, segments: path.split("/").filter(Boolean), public: opts.public ?? false, handler };
}

const PREFIX = "/api/v1";

// Bearer tokens are not ambient credentials, so a wildcard origin doesn't expose
// signed-in users to cross-site requests. Needed for `expo start --web` only.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Matchbase-Org",
  "Access-Control-Max-Age": "600",
};

function match(routes: ApiRoute[], method: string, segments: string[]) {
  let pathMatched = false;
  for (const r of routes) {
    if (r.segments.length !== segments.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < segments.length; i++) {
      const pattern = r.segments[i];
      if (pattern.startsWith(":")) params[pattern.slice(1)] = decodeURIComponent(segments[i]);
      else if (pattern !== segments[i]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    pathMatched = true;
    if (r.method === method) return { route: r, params, pathMatched };
  }
  return { route: null, params: {}, pathMatched };
}

function respond(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(status === 204 ? {} : { "Content-Type": "application/json; charset=utf-8" }),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...CORS_HEADERS,
      ...extra,
    },
  });
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  const m = header ? /^Bearer\s+([A-Za-z0-9_\-.]{10,2048})$/.exec(header.trim()) : null;
  return m ? m[1] : null;
}

export function createApiHandler(routes: ApiRoute[]) {
  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return respond(204, null);
    const url = new URL(req.url);
    const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
    const segments = path.split("/").filter(Boolean);
    const { route: r, params, pathMatched } = match(routes, req.method, segments);
    if (!r) {
      return pathMatched ? respond(405, errorBody("bad_request", `Method ${req.method} is not allowed here.`)) : respond(404, errorBody("not_found", "No such API endpoint."));
    }

    const token = bearerToken(req);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
    try {
      const orgHeader = req.headers.get("x-matchbase-org")?.trim();
      const orgId = orgHeader && /^[\w-]{1,64}$/.test(orgHeader) ? orgHeader : undefined;
      const data = await withBearer({ token, orgId }, async () => {
        if (!r.public) {
          const session = await getSessionUser();
          if (!session) throw new ApiError(401, "unauthenticated", token ? "Your session has expired or is invalid. Sign in again." : "Sign in to continue.");
        }
        return r.handler({ req, params, query: url.searchParams, token, ip });
      });
      return respond(200, data ?? { ok: true });
    } catch (err) {
      const { status, body, headers } = toErrorResponse(err);
      return respond(status, body, headers);
    }
  };
}
