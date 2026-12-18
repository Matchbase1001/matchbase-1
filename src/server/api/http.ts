import "server-only";
import { z } from "zod";
import type { ApiErrorBody, ApiErrorCode } from "@/lib/api/contracts";
import type { ActionResult } from "@/server/actions/result";
import { UserFacingError } from "@/server/actions/result";
import { AuthorizationError } from "@/server/auth/session";

type FailureStatus = 400 | 401 | 403 | 404 | 409 | 429;

/** Thrown when a bearer token is missing, expired or revoked. */
export class AuthenticationError extends Error {}
import { ClarificationError } from "@/server/services/clarifications";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const notFound = (message = "Not found.") => new ApiError(404, "not_found", message);

const CODE_FOR_STATUS: Record<FailureStatus, ApiErrorCode> = {
  400: "bad_request",
  401: "unauthenticated",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  429: "rate_limited",
};

/** Turns a server action's result into data, or throws an ApiError carrying the action's own status and message. */
export function unwrap<T>(result: ActionResult<T>): T {
  if (result.ok) return result.data as T;
  // Actions report expected failures as plain messages: permission problems read as 403, the rest as 400.
  const msg = result.error;
  const status: FailureStatus = /permission|your access|not allowed|only an account owner/i.test(msg) ? 403 : /not (be )?found|no longer exists/i.test(msg) ? 404 : /already/i.test(msg) ? 409 : 400;
  throw new ApiError(status, CODE_FOR_STATUS[status], result.error);
}

const MAX_BODY_BYTES = 256 * 1024;

export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) throw new ApiError(400, "bad_request", "Request body is too large.");
  let raw: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) throw new Error("too large");
    raw = text.length ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "bad_request", "Request body must be valid JSON.");
  }
  return validate(schema, raw);
}

export function parseQuery<S extends z.ZodType>(params: URLSearchParams, schema: S): z.infer<S> {
  return validate(schema, Object.fromEntries(params.entries()));
}

function validate<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join(".") || "_";
    fields[key] ??= issue.message;
  }
  const first = parsed.error.issues[0];
  const message = first ? `${first.path.length ? `${first.path.join(".")}: ` : ""}${first.message}` : "Invalid request.";
  throw new ApiError(400, "validation_failed", message, fields);
}

export function errorBody(code: ApiErrorCode, message: string, fields?: Record<string, string>): ApiErrorBody {
  return { error: fields ? { code, message, fields } : { code, message } };
}

function nextDigest(err: unknown): string | null {
  if (err && typeof err === "object" && "digest" in err && typeof (err as { digest: unknown }).digest === "string") return (err as { digest: string }).digest;
  return null;
}

/** Maps any thrown error to a consistent `{ error: { code, message } }` response. Unexpected errors are logged, never echoed. */
export function toErrorResponse(err: unknown): { status: number; body: ApiErrorBody; headers?: Record<string, string> } {
  if (err instanceof ApiError) return { status: err.status, body: errorBody(err.code, err.message, err.fields), headers: err.headers };
  if (err instanceof AuthenticationError) return { status: 401, body: errorBody("unauthenticated", err.message) };
  if (err instanceof AuthorizationError) return { status: 403, body: errorBody("forbidden", err.message) };
  if (err instanceof ClarificationError || err instanceof UserFacingError) {
    const status: FailureStatus = /already/i.test(err.message) ? 409 : /not (be )?found/i.test(err.message) ? 404 : 400;
    return { status, body: errorBody(CODE_FOR_STATUS[status], err.message) };
  }
  if (err instanceof z.ZodError) return { status: 400, body: errorBody("validation_failed", err.issues[0]?.message ?? "Invalid request.") };
  const digest = nextDigest(err);
  // assertJobAccess() calls notFound() so other tenants' records look the same as missing ones.
  if (digest?.startsWith("NEXT_HTTP_ERROR_FALLBACK;404")) return { status: 404, body: errorBody("not_found", "Not found.") };
  if (digest?.startsWith("NEXT_HTTP_ERROR_FALLBACK;403")) return { status: 403, body: errorBody("forbidden", "You don't have access to this.") };
  // The router has already checked the session, so a redirect here means this account can't use that side of the app.
  if (digest?.startsWith("NEXT_REDIRECT")) return { status: 403, body: errorBody("forbidden", "This account can't use that part of the app.") };
  console.error("[api] Unexpected error", err);
  return { status: 500, body: errorBody("internal", "Something went wrong. Please try again.") };
}
