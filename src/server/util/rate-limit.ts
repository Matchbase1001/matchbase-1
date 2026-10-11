import "server-only";

/**
 * Fixed-window in-memory rate limiter. Adequate for a single-process demo;
 * production should use a shared store (e.g. Postgres or Redis).
 */
const g = globalThis as unknown as { __mfRate?: Map<string, { count: number; resetAt: number }> };
const buckets = (g.__mfRate ??= new Map());

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterMs: number } {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterMs: 0 };
  }
  b.count++;
  return b.count > limit ? { ok: false, retryAfterMs: b.resetAt - now } : { ok: true, retryAfterMs: 0 };
}
