import { cache } from "react";

/**
 * Per-request memo for server reads. Vitest runs outside a React request, so
 * caching is skipped there and auth tests can switch tokens in one process.
 */
export function requestCache<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  if (process.env.VITEST) return fn;
  return cache(fn);
}
