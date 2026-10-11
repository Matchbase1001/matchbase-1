import "server-only";
import { AuthorizationError } from "@/server/auth/session";
import { ClarificationError } from "@/server/services/clarifications";

export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

export class UserFacingError extends Error {}

/** Runs an action body, turning expected failures into user-facing messages and logging the rest. */
export async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof AuthorizationError || err instanceof ClarificationError || err instanceof UserFacingError) {
      return { ok: false, error: err.message };
    }
    // Let Next.js control-flow errors (redirect/notFound) propagate.
    if (err && typeof err === "object" && "digest" in err && typeof (err as { digest: unknown }).digest === "string" && /NEXT_(REDIRECT|HTTP_ERROR)/.test((err as { digest: string }).digest))
      throw err;
    console.error("[action] Unexpected error", err);
    return { ok: false, error: "Something went wrong and the change was not saved. Please try again." };
  }
}
