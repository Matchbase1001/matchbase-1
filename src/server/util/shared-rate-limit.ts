import "server-only";
import { createHash } from "node:crypto";
import { dataMode } from "@/server/db/mode";
import { serviceClient } from "@/server/supabase/clients";
import { rateLimit } from "./rate-limit";

/**
 * A rate limit shared by every server instance (stored in the database).
 *
 * The in-memory limiter only sees requests that reach the same server copy,
 * and the live site runs many. Keys are hashed before they are stored, so no
 * email address or IP address is kept. If the database can't be reached the
 * in-memory limiter decides, so a database hiccup never blocks real applicants.
 */
export async function sharedRateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const local = rateLimit(key, limit, windowMs).ok;
  if (dataMode() === "demo") return local;
  try {
    const hashed = createHash("sha256").update(key).digest("base64url");
    const { data, error } = await serviceClient().rpc("hit_rate_limit", { p_key: hashed, p_limit: limit, p_window_seconds: Math.round(windowMs / 1000) });
    if (error) throw error;
    return data === true && local;
  } catch (err) {
    console.warn("[rate-limit] shared limiter unavailable, using this server's count only", err instanceof Error ? err.message : err);
    return local;
  }
}
